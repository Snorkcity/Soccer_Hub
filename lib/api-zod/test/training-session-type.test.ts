import test from "node:test";
import assert from "node:assert/strict";
import { sameTypeSessions, suggestTrainingType } from "../src/trainingSessionType";

const matches = [{ date: "2026/11/28", opponent: "Wanderers" }, { date: "2026/12/12", opponent: "Monaro" }];
test("suggests only from days either side of a match", () => {
  assert.equal(suggestTrainingType("2026-11-30", matches)?.type, "md_plus_2");
  assert.equal(suggestTrainingType("2026-12-10", matches)?.type, "md_minus_2");
  assert.equal(suggestTrainingType("2026-12-11", matches)?.type, "md_minus_1");
  assert.equal(suggestTrainingType("2026-12-03", matches), null);
});
test("compares like with like, untagged keeps everything", () => {
  const all = [{ sessionType: "high" }, { sessionType: "md_plus_2" }, { sessionType: null }];
  assert.equal(sameTypeSessions(all, all[1]).length, 1);
  assert.equal(sameTypeSessions(all, all[2]).length, 3);
});
