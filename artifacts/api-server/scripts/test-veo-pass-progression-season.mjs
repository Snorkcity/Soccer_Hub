import assert from "node:assert/strict";
import { build } from "esbuild";

const result = await build({
  stdin: { contents: `
    export * from "./artifacts/api-server/src/lib/veoPassProgressionSeason";
    export * from "./artifacts/api-server/src/lib/veoPassProgression";
    export { seasonKey } from "./artifacts/api-server/src/lib/veoAnalytics2Parser";
  `, resolveDir: process.cwd() },
  bundle: true, platform: "node", format: "esm", write: false,
});
const { aggregatePassProgressionSeason: aggregate, sumPassProgressionCounts: sum,
  computeVeoPassProgression: compute, emptyPassProgressionCounts: empty, seasonKey } =
  await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
const a = { ...empty(), attempted: 4, located: 2, completed: 3, completedLocated: 1,
  forward: 2, completedForward: 1, finalThirdEntries: 1, averageLengthMetres: 10, averageEntryLengthMetres: 20, providerDistanceCount: 2 };
const b = { ...empty(), attempted: 12, located: 6, completed: 8, completedLocated: 5,
  forward: 4, sideways: 1, backward: 1, completedForward: 3, finalThirdEntries: 3, withinFinalThird: 2,
  averageLengthMetres: 30, averageEntryLengthMetres: 40, estimatedDistanceCount: 6 };
const c = sum([a, b]);
const progressed = sum([{ ...a, progressiveCompleted: 2, progressiveGainMetres: 50 },
  { ...b, progressiveCompleted: 1, progressiveGainMetres: 20 }]);
assert.equal(progressed.progressiveCompleted, 3);
assert.equal(progressed.progressiveGainMetres, 70);
const legacy = { ...a };
delete legacy.progressiveCompleted;
delete legacy.progressiveGainMetres;
assert.equal(sum([legacy]).progressiveCompleted, undefined, "Legacy absence is not zero");
assert.equal(sum([legacy, a]).progressiveCompleted, undefined, "Mixed legacy coverage is not a complete total");
assert.equal(c.attempted, 16);
assert.equal(c.averageLengthMetres, 25, "Distances weighted by located events, not match averages");
assert.equal(c.averageEntryLengthMetres, 35);
assert.equal(c.located, c.forward + c.sideways + c.backward);
assert.equal(sum([]).averageLengthMetres, null);
const make = (id, counts, identities = [], available = true) => ({
  id, veoMatchId: `game-${id}`, title: "Match", opponent: "Other", startsAt: `2026-01-${String(id).padStart(2, "0")}`,
  progression: { ...compute(null, []), available, own: counts,
    players: [{ key: "own:4", name: "Same Name", side: "own", jersey: "4", counts }] },
  identities: new Map(identities),
});
const durable = ["own:4", { key: "own:roster:7", name: "Defender", linkedIdentity: true }];
const rows = [make(1, a, [durable]), make(2, b, [durable]), make(3, empty(), [], false), make(4, a), make(5, b)];
const season = aggregate(8, "2026", "Our Club", rows);
assert.equal(season.totalCount, 5);
assert.equal(season.coverageCount, 4);
assert.equal(season.players.length, 3, "Same shirt/name without durable ID must not merge");
const defender = season.players.find(p => p.key === durable[1].key);
assert.equal(defender.matchCount, 2);
assert.equal(defender.counts.averageLengthMetres, 25);
assert.equal(defender.counts.finalThirdEntries, 4);
assert.equal(defender.matches.length, 2);
assert.equal(season.players.filter(p => !p.linkedIdentity).length, 2);
assert.equal(season.matches[2].available, false);
assert.equal(season.own.attempted, season.players.reduce((n, p) => n + p.counts.attempted, 0));
assert.equal(season.own.attempted, season.matches.reduce((n, m) => n + m.counts.attempted, 0));
assert.equal(aggregate(8, "2027", "Our Club", []).coverageCount, 0);
// Match evidence and registered identities use the established season key,
// not names, jerseys or a cross-team ID guess.
const player = { team: { side: "own" }, identity: { rosterPlayerId: 7, jerseyNumber: 4 } };
assert.equal(seasonKey(player, "one", 0), seasonKey({ ...player, identity: { rosterPlayerId: 7, jerseyNumber: 24 } }, "two", 0));
assert.notEqual(seasonKey({ ...player, identity: { jerseyNumber: 4 } }, "one", 0),
  seasonKey({ ...player, identity: { jerseyNumber: 4 } }, "two", 0));
const opponent = { team: { side: "opponent" }, identity: { veoPlayerId: "same", jerseyNumber: 4 } };
assert.notEqual(seasonKey(opponent, "one", 0), seasonKey(opponent, "two", 0));
console.log("PASS season passing: weighted averages, safe identities/shirt changes, no name-only merges, evidence coverage, empty campaigns and team/player reconciliation.");
