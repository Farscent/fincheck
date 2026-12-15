import { test } from "node:test";
import assert from "node:assert/strict";
import { monetaryCandidates } from "../shared/natural-money.ts";
test("monetary shorthand evidence rejects invented amounts", () => {
  assert.deepEqual(
    monetaryCandidates("3 juta 800 ribu 1,5 juta 500rb 2jt IDR 800,000"),
    [3000000, 800000, 1500000, 500000, 2000000, 800000],
  );
  assert.ok(!monetaryCandidates("IDR 800,000").includes(800010));
});
