import { closeSync, openSync, unlinkSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { corpusVersion, publicPassages, type Passage } from "./knowledge.ts";
import type { Locale } from "../../shared/locale.ts";

type IndexMetadata = {
  corpusVersion: string;
  model: string;
  digest: string;
  dimension: number;
};
export const knowledgeLocales = ["id-ID", "en-US"] as const;
export type KnowledgeChunk = { passage: Passage; locale: Locale };
export const knowledgeChunks = publicPassages.flatMap((passage) =>
  knowledgeLocales.map((locale) => ({ passage, locale })),
);

function normalize(vector: readonly number[], dimension: number) {
  if (
    !Number.isSafeInteger(dimension) ||
    dimension < 1 ||
    dimension > 4096 ||
    vector.length !== dimension ||
    !vector.every(Number.isFinite)
  )
    throw new Error("Invalid embedding dimensions or values.");
  const magnitude = Math.hypot(...vector);
  if (!magnitude || !Number.isFinite(magnitude))
    throw new Error("Invalid embedding magnitude.");
  return vector.map((value) => value / magnitude);
}

export function writeKnowledgeVectorIndex(
  file: string,
  encoder: Pick<IndexMetadata, "model" | "digest">,
  vectors: readonly (readonly number[])[],
) {
  if (
    vectors.length !== knowledgeChunks.length ||
    !encoder.model ||
    !encoder.digest
  )
    throw new Error(
      "The index requires an embedding for each public passage and language.",
    );
  const dimension = vectors[0].length;
  const normalized = vectors.map((vector) => normalize(vector, dimension));
  // Reserve a new file so building a corpus cannot overwrite a ledger or old index.
  closeSync(openSync(file, "wx"));
  try {
    const db = new DatabaseSync(file);
    try {
      db.exec(`
        BEGIN;
        CREATE TABLE index_metadata (
          corpusVersion TEXT NOT NULL, model TEXT NOT NULL, digest TEXT NOT NULL, dimension INTEGER NOT NULL
        );
        CREATE TABLE public_vectors (
          passage_id TEXT NOT NULL, locale TEXT NOT NULL, text TEXT NOT NULL,
          source_json TEXT NOT NULL, embedding_json TEXT NOT NULL,
          PRIMARY KEY (passage_id, locale)
        );
      `);
      db.prepare("INSERT INTO index_metadata VALUES (?,?,?,?)").run(
        corpusVersion,
        encoder.model,
        encoder.digest,
        dimension,
      );
      const insert = db.prepare(
        "INSERT INTO public_vectors VALUES (?,?,?,?,?)",
      );
      knowledgeChunks.forEach(({ passage, locale }, index) => {
        insert.run(
          passage.id,
          locale,
          passage.text[locale],
          JSON.stringify(passage.source),
          JSON.stringify(normalized[index]),
        );
      });
      db.exec("COMMIT");
    } finally {
      db.close();
    }
  } catch (error) {
    unlinkSync(file);
    throw error;
  }
}

export function openKnowledgeVectorIndex(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const metadata = db.prepare("SELECT * FROM index_metadata").get() as
      IndexMetadata | undefined;
    if (!metadata || metadata.corpusVersion !== corpusVersion)
      throw new Error(
        "The public corpus has changed. Build a new vector index.",
      );
    const rows = db
      .prepare(
        "SELECT passage_id, locale, embedding_json FROM public_vectors ORDER BY passage_id, locale",
      )
      .all() as {
      passage_id: string;
      locale: Locale;
      embedding_json: string;
    }[];
    if (rows.length !== knowledgeChunks.length)
      throw new Error("The vector index is incomplete.");
    const passageById = new Map(
      publicPassages.map((passage) => [passage.id, passage]),
    );
    const candidates = rows.map((row) => {
      const passage = passageById.get(row.passage_id);
      if (!passage || !knowledgeLocales.includes(row.locale))
        throw new Error("Invalid public passage or locale.");
      const vector: unknown = JSON.parse(row.embedding_json);
      if (!Array.isArray(vector)) throw new Error("Invalid stored vector.");
      return {
        passage,
        locale: row.locale,
        vector: normalize(vector, metadata.dimension),
      };
    });
    return {
      metadata,
      search(
        embedding: readonly number[],
        locale: Locale,
        candidatesOnly?: ReadonlySet<string>,
      ) {
        const query = normalize(embedding, metadata.dimension);
        // Compare all passage vectors, including the other language. Return
        // one result per passage and keep its preferred-language text.
        const scores = new Map<Passage, number>();
        for (const candidate of candidates) {
          if (candidatesOnly && !candidatesOnly.has(candidate.passage.id))
            continue;
          const score = candidate.vector.reduce(
            (sum, value, i) => sum + value * query[i],
            0,
          );
          scores.set(
            candidate.passage,
            Math.max(scores.get(candidate.passage) ?? -1, score),
          );
        }
        return [...scores]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([passage, score]) => ({
            id: passage.id,
            score,
            text: passage.text[locale],
            source: passage.source,
          }));
      },
    };
  } finally {
    db.close();
  }
}
