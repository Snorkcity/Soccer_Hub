import assert from "node:assert/strict";
import { build } from "esbuild";
const bundled = await build({ stdin: { contents: `
export * from "./artifacts/api-server/src/lib/veoReportOverview";
export * from "./artifacts/api-server/src/lib/veoPassProgression";
`, resolveDir: process.cwd() }, bundle: true, platform: "node", format: "esm", write: false });
const { buildVeoReportOverview: buildOverview, reportEventsWithoutScoringShotDuplicates: dedup,
  computeVeoPassProgression: progression } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
const periods = [{ own_side: "right" }];
const shots = Array.from({ length: 12 }, (_, i) => ({
  id: `s${i}`, eventType: "FootballShot", team: "Own", periodId: 1, periodTimeMs: 1000 * i,
  x: i < 6 ? .1 : .6, z: .5, outcome: i < 3 || i === 6 ? 1 : null,
}));
const goals = shots.filter(e => e.outcome === 1).map(e => ({ ...e, id: `g${e.id}`, eventType: "FootballGoal" }));
const passes = Array.from({ length: 4 }, (_, i) => ({
  id: `p${i}`, eventType: "pass", team: "Own", periodId: 1, x: [.9, .5, .1, .7][i], z: .5,
  outcome: i < 3 ? 1 : 0, playerJersey: 4, attributes: { receiver_x: .2, receiver_z: .5 },
}));
const summary = [
  ["football_goal_total", 4], ["football_assist_total", 3], ["football_dribble_total", 17],
  ["football_duel_total", 76], ["football_tackle_total", 25], ["football_loose_total", 11], ["football_interception_total", 30],
].map(([type, value]) => ({ type, value, unit: null }));
const raw = { crossMatchPlayer: { items: [{ player_id: "synthetic", team_id: "own", jersey_number: 4, stats: summary }] },
  matchEvents: { events: [...shots, ...goals, ...passes] } };
const run = (r = raw, ps = periods, status = "complete") => buildOverview({
  source: { status, raw: r, teamId: "own" }, periods: ps, focusClub: "Test Club",
  progression: progression({ status, matchEvents: r.matchEvents }, ps),
  officialGoals: 5, possession: { value: 52, source: "Official/manual" },
});
const o = run();
assert.equal(o.attacking[0].value, 5, "Official goals remain separate from conversion numerator");
assert.equal(o.attacking[1].value, 3);
assert.equal(o.defending.find(b => b.key === "duels").value, 76);
assert.equal(o.defending.find(b => b.key === "interceptions").value, 30);
assert.deepEqual(o.conversion.map(c => [c.goals, c.attempts]), [[4, 12], [3, 6], [1, 6]]);
assert.equal(o.attacking.find(b => b.key === "insideBox").value, 6);
assert.equal(o.distribution.find(b => b.key === "completed").value, 3);
assert.equal(o.distribution.find(b => b.key === "completed").total, 4);
const progressive = o.distribution.at(-1);
assert.equal(progressive.key, "progressiveCompleted", "Progressive passes occupy final distribution slot");
assert.equal(progressive.value, 2);
assert.equal(progressive.breakdown.players.reduce((sum, p) => sum + p.value, 0), 2);
assert.equal(progressive.breakdown.eventTotal, 2);
assert.equal(progressive.opponent.source, progressive.source, "Both progressive counts use located pass events");
assert.equal(o.locatedPasses, 3);
assert.equal(o.passZones.reduce((a, b) => a + b, 0), 3);
const mirror = structuredClone(raw);
mirror.matchEvents.events.forEach(e => { if (e.x != null) e.x = 1 - e.x; if (e.z != null) e.z = 1 - e.z; });
assert.deepEqual(run(mirror, [{ own_side: "left" }]).passZones, o.passZones);
assert.equal(run(raw, []).locatedPasses, 0);
assert.equal(run(raw, []).conversion[1].attempts, null);
assert.equal(run(raw, periods, "partial").conversion[0].attempts, null);
const incompleteGoals = structuredClone(raw);
incompleteGoals.matchEvents.events = incompleteGoals.matchEvents.events.filter(e => e.id !== "gs0");
assert.equal(run(incompleteGoals).conversion[0].goals, null, "Mismatched goals/outcomes stay unknown");
const missingScoring = structuredClone(raw);
missingScoring.matchEvents.events = missingScoring.matchEvents.events.filter(e => e.eventType !== "FootballGoal");
missingScoring.matchEvents.events.filter(e => e.eventType === "FootballShot").forEach(e => e.outcome = null);
assert.equal(run(missingScoring).conversion[0].goals, null, "An older feed missing scoring outcomes must not display false 0% when summaries record goals");
missingScoring.crossMatchPlayer.items[0].stats.find(s => s.type === "football_goal_total").value = 0;
assert.equal(run(missingScoring).conversion[0].goals, null, "A goal-less camera feed is incomplete when the official score records goals");
const genuineZero = buildOverview({ source: { status: "complete", raw: missingScoring, teamId: "own" },
  periods, focusClub: "Test Club", progression: progression({ status: "complete", matchEvents: missingScoring.matchEvents }, periods),
  officialGoals: 0, possession: null });
assert.equal(genuineZero.conversion[0].goals, 0, "A confirmed scoreless match retains a real zero");
const classic = [...shots, ...goals].map(e => ({ id: e.id, event_type: e.eventType, team: e.team, period_id: e.periodId, period_time_ms: e.periodTimeMs }));
assert.equal(dedup(classic, { status: "complete", raw }).length, 12);
assert.equal(classic.length, 16, "No source mutation");
assert.equal(dedup(classic, { status: "partial", raw }).length, 16);
const empty = buildOverview({ source: undefined, periods: [], focusClub: "Test", progression: progression(null, []), officialGoals: null, possession: null });
assert.equal(empty.available, false);
assert.equal(empty.defending[0].value, null);
assert.equal(empty.distribution.at(-1).value, null, "Missing passing evidence is not zero");
console.log("PASS report overview: 4/12, 3/6, 1/6 conversion; separate official goals; summary badges; origin zones and mirroring; missing evidence; exact scoring-shot dedup.");
