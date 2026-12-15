import assert from "node:assert/strict";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  knowledgeChunks,
  openKnowledgeVectorIndex,
  writeKnowledgeVectorIndex,
} from "../server/copilot/knowledge-vectors.ts";
import { retrieveEducation } from "../server/copilot/knowledge.ts";
import {
  createKnowledgeSearch,
  publicIndexName,
} from "../server/copilot/knowledge-search.ts";
import { localEncoder } from "../server/copilot/local-encoder.ts";

test("Book 9 adds page-linked guidance across core financial topics", () => {
  for (const [query, id] of [
    ["Apa itu kekayaan bersih?", "ojk9-net-worth-2019"],
    ["How does a debt repayment ratio work?", "ojk9-debt-affordability-2019"],
    ["Apa itu reksa dana?", "ojk9-investment-instruments-2019"],
    ["What is insurance?", "ojk9-insurance-2019"],
    ["Saya ingin cek privasi aplikasi keuangan", "ojk9-digital-planning-2019"],
  ]) {
    const [first] = retrieveEducation(query);
    assert.equal(first?.id, id);
    assert.match(first.source.url, /ojk\.go\.id.*#page=\d+$/);
    assert.ok(first.lesson);
  }
});

test("a standalone vector index stores the public corpus and ranks each passage once", () => {
  const dir = mkdtempSync(join(tmpdir(), "fincheck-knowledge-"));
  const file = join(dir, "test.sqlite");
  try {
    const desired = "ojk9-net-worth-2019";
    const vectors = knowledgeChunks.map(({ passage }) =>
      passage.id === desired ? [2, 0] : [0, 1],
    );
    const model = { model: "synthetic-only", digest: "test-digest" };
    writeKnowledgeVectorIndex(file, model, vectors);
    assert.throws(
      () => writeKnowledgeVectorIndex(file, model, vectors),
      /EEXIST/,
    );
    const index = openKnowledgeVectorIndex(file);
    assert.equal(index.metadata.model, model.model);
    const matches = index.search([1, 0], "id-ID");
    assert.equal(matches[0].id, desired);
    assert.equal(matches[0].score, 1);
    assert.match(matches[0].text, /Neraca pribadi/);
    assert.equal(matches.filter(({ id }) => id === desired).length, 1);
    assert.throws(() => index.search([1, 2, 3], "en-US"), /Invalid embedding/);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(dir);
  }
});

test("the live index encodes bilingual paraphrases and retains source and scope checks", () => {
  const dir = mkdtempSync(join(tmpdir(), "fincheck-live-index-"));
  const file = join(dir, publicIndexName);
  try {
    const search = createKnowledgeSearch(dir);
    const reopened = createKnowledgeSearch(dir);
    assert.equal(
      openKnowledgeVectorIndex(file).metadata.model,
      localEncoder.model,
    );
    for (const [question, id] of [
      ["Why does the same money buy less?", "bi-inflation-definition"],
      [
        "Apa arti harta yang saya punya dikurangi utang?",
        "ojk9-net-worth-2019",
      ],
      ["What if clients pay at different times?", "ojk9-variable-income-2019"],
    ]) {
      assert.equal(retrieveEducation(question).length, 0);
      assert.equal(search(question)[0]?.id, id);
      assert.equal(reopened(question)[0]?.id, id);
    }
    assert.equal(search("How can I buffer a video stream?").length, 0);
    assert.equal(search("Why does the same money buy less?", "goal").length, 0);
    assert.deepEqual(
      search("Why build emergency savings before saving for a holiday?").map(
        ({ id }) => id,
      ),
      ["ojk9-liquidity-2019", "ojk9-goals-2019"],
    );
  } finally {
    rmSync(file, { force: true });
    rmdirSync(dir);
  }
});
