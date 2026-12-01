import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { build } = createRequire(new URL("../../api-server/package.json", import.meta.url))("esbuild");
const result = await build({ entryPoints: ["artifacts/bufc-hub/src/lib/footballSeasonTrends.ts"],
  bundle: true, write: false, platform: "node", format: "esm" });
const { buildFootballSeasonTrends } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
const metric = (key, value) => ({ key, value, label: key, observedMatches: 1, perAppearance: null, source: "Synthetic source" });
const player = { key: "player", name: "Test Player", linkedIdentity: true, appearances: null,
  metrics: [metric("tackles", 3), metric("completed", 25)], matches: [
    { key: "late", date: "2026/09/05", opponent: "B", metrics: [metric("tackles", 0), metric("completed", 25)] },
    { key: "early", date: "2026-08-05T12:00:00Z", opponent: "A", metrics: [metric("tackles", 3)] },
    { key: "missing", date: null, opponent: "C", metrics: [metric("tackles", 7)] },
    { key: "invalid", date: "2026-02-30", opponent: "D", metrics: [metric("tackles", 9)] },
    { key: "same-day", date: "2026-09-05", opponent: null, metrics: [metric("tackles", null)] },
    { key: "gap", date: "2026-08-20", opponent: "E", metrics: [metric("completed", NaN)] },
  ] };
const before = JSON.stringify(player);
const t = buildFootballSeasonTrends(player);
assert.deepEqual(t.points.map(p => p.key), ["early", "gap", "late", "same-day"]);
assert.equal(t.undatedMatches, 2);
assert.equal(t.points[2].values.tackles, 0, "Real zero stays zero");
assert.equal(t.points[1].values.tackles, null, "Missing action stays a gap, not zero");
assert.equal(t.points[1].values.completed, null, "Non-finite values are not charted");
assert.equal(t.points[3].opponent, "Opponent unknown");
assert.equal(t.groups.find(g => g.key === "defending").metrics.find(m => m.key === "tackles").observedMatches, 2);
assert.equal(t.groups.find(g => g.key === "duels").hasData, false);
const progress = buildFootballSeasonTrends({ ...player, matches: [
  { key: "p1", date: "2026-08-01", opponent: "A", metrics: [metric("progressiveCompleted", 0)] },
  { key: "p2", date: "2026-08-08", opponent: "B", metrics: [] },
  { key: "p3", date: "2026-08-15", opponent: "C", metrics: [metric("progressiveCompleted", 5)] },
] });
assert.deepEqual(progress.points.map(p => p.values.progressiveCompleted), [0, null, 5]);
assert.equal(progress.groups.find(g => g.key === "forward").metrics.find(m => m.key === "progressiveCompleted").observedMatches, 2);
assert.equal(t.groups.find(g => g.key === "distance").unit, "metres");
assert.deepEqual(t.groups.find(g => g.key === "passing").metrics.find(m => m.key === "completed").sources, ["Synthetic source"]);
assert.equal(JSON.stringify(player), before, "Never mutate saved API evidence");
assert.equal(buildFootballSeasonTrends({ ...player, matches: [] }).points.length, 0);
console.log("PASS chronological player season charts: dates, same-day matches, unknown dates, zero vs missing, invalid values, source coverage and immutability.");
