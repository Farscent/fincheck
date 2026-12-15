import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import {
  corpusVersion,
  publicPassages,
  retrieveEducation,
  type Passage,
} from "./knowledge.ts";
import {
  openKnowledgeVectorIndex,
  writeKnowledgeVectorIndex,
} from "./knowledge-vectors.ts";
import {
  encodeEducationQuery,
  encodeKnowledgeCorpus,
  localEncoder,
} from "./local-encoder.ts";

export const publicIndexName =
  "education-" + corpusVersion + "-" + localEncoder.digest + ".sqlite";

export function createKnowledgeSearch(
  directory: string,
): typeof retrieveEducation {
  mkdirSync(directory, { recursive: true });
  const file = join(directory, publicIndexName);
  if (!existsSync(file)) {
    const staging = mkdtempSync(join(directory, ".build-"));
    const stagedFile = join(staging, "public.sqlite");
    try {
      writeKnowledgeVectorIndex(
        stagedFile,
        localEncoder,
        encodeKnowledgeCorpus(),
      );
      try {
        // A concurrent server can publish the same immutable corpus first.
        // Linking publishes the complete database and never replaces a file.
        linkSync(stagedFile, file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    } finally {
      if (existsSync(stagedFile)) unlinkSync(stagedFile);
      rmdirSync(staging);
    }
  }

  const index = openKnowledgeVectorIndex(file);
  if (
    index.metadata.model !== localEncoder.model ||
    index.metadata.digest !== localEncoder.digest
  )
    throw new Error("Invalid FinCheck public vector index encoder.");
  const byId = new Map(publicPassages.map((passage) => [passage.id, passage]));

  return (question, topic) => {
    const keyword = retrieveEducation(question, topic);
    const { vector, supportingPassages } = encodeEducationQuery(question);
    const eligible = new Map<string, Passage>();
    for (const passage of keyword) eligible.set(passage.id, passage);
    for (const id of supportingPassages) {
      const passage = byId.get(id);
      if (passage && (!topic || passage.topic === topic))
        eligible.set(id, passage);
    }
    if (!eligible.size || !vector.some((value) => value !== 0)) return keyword;

    // Fuse exact cosine and keyword ranks. Vectors can add a passage only
    // when a reviewed bilingual concept supports the match.
    const rankedVectors = index.search(
      vector,
      "id-ID",
      new Set(eligible.keys()),
    );
    const scores = new Map<string, number>();
    keyword.forEach(({ id }, rank) => scores.set(id, 2 / (10 + rank + 1)));
    rankedVectors.forEach(({ id, score }, rank) => {
      if (score > 0)
        scores.set(id, (scores.get(id) ?? 0) + 1 / (10 + rank + 1));
    });
    return [...scores]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => eligible.get(id)!);
  };
}
