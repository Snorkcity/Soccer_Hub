import assert from "node:assert/strict";
import { build } from "esbuild";

const output = await build({
  entryPoints: ["artifacts/api-server/src/lib/veoPassProgression.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
});
const { computeVeoPassProgression: compute } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString("base64")}`
);
const periods = [{ own_side: "right" }, { own_side: "left" }];
const pass = (overrides = {}) => ({
  eventType: "pass", team: "Own", periodId: 1, periodTimeMs: 5000,
  playerJersey: "04", outcome: 1, x: 0.7, z: 0.5,
  attributes: { receiver_x: 0.2, receiver_z: 0.5, receiver_jersey: 9 },
  ...overrides,
});
const run = (events, ps = periods, names = []) => compute({ status: "complete", matchEvents: { events } }, ps, names);
const entry = run([pass()], periods, [{ side: "own", jersey: "4", name: "Defender" }]);
assert.equal(entry.own.forward, 1);
assert.equal(entry.own.completedForward, 1);
assert.equal(entry.own.finalThirdEntries, 1);
assert.equal(entry.own.withinFinalThird, 0);
assert.equal(entry.players[0].name, "Defender");
assert.equal(entry.finalThirdPasses[0].periodSeconds, 5);
assert.equal(entry.finalThirdPasses[0].lengthMetres, 52.49999999999999);

// Mirroring both coordinates and direction preserves the attacking interpretation.
for (const [team, periodId] of [["Own", 2], ["Opponent", 1]]) {
  const r = run([pass({ team, periodId, x: 0.3, attributes: { receiver_x: 0.8, receiver_z: 0.5 } })]);
  const c = team === "Own" ? r.own : r.opponent;
  assert.equal(c.finalThirdEntries, 1);
  assert.equal(c.completedForward, 1);
}
const opponentSecond = run([pass({ team: "Opponent", periodId: 2 })]);
assert.equal(opponentSecond.opponent.finalThirdEntries, 1);

// Angle is measured in physical proportions, not on an unscaled unit square.
const sideways = angle => {
  const lateralMetres = 10, forwardMetres = Math.tan(angle * Math.PI / 180) * lateralMetres;
  return pass({ x: 0.5, z: 0.5, attributes: { receiver_x: 0.5 - forwardMetres / 105, receiver_z: 0.5 + lateralMetres / 68 } });
};
assert.equal(run([sideways(22), sideways(-22)]).own.sideways, 2);
assert.equal(run([sideways(22.1)]).own.forward, 1);
assert.equal(run([sideways(-22.1)]).own.backward, 1);

const third = run([
  pass(), pass({ outcome: 0 }),
  pass({ x: 0.3, attributes: { receiver_x: 0.1, receiver_z: 0.5 } }),
  pass({ x: 0.3, attributes: { receiver_x: 0.32, receiver_z: 0.5 } }),
  pass({ x: 0.3, attributes: { receiver_x: 0.7, receiver_z: 0.5 } }),
]);
assert.equal(third.own.finalThirdEntries, 1, "failed entry never earns successful progression");
assert.equal(third.own.withinFinalThird, 2, "completed backward within third still recognised");
assert.equal(third.finalThirdPasses.length, 3, "entries and retained passes are disjoint");
assert.equal(run([pass({ x: 1 / 3 })]).own.withinFinalThird, 1, "boundary is inside third");
assert.equal(run([pass({ attributes: { receiver_x: 1 / 3, receiver_z: 0.5 } })]).own.finalThirdEntries, 1);

for (const broken of [
  pass({ x: null }), pass({ x: "" }), pass({ x: -0.1 }), pass({ periodId: null }),
  pass({ attributes: {} }), pass({ attributes: { receiver_x: 0.7, receiver_z: 0.5 } }),
]) {
  const r = run([broken]);
  assert.equal(r.own.attempted, 1);
  assert.equal(r.own.located, 0);
  assert.equal(r.own.finalThirdEntries, 0);
  assert.equal(r.own.averageLengthMetres, null);
}
assert.equal(run([pass()], [{ own_side: "unknown" }]).own.located, 0);
const unknown = run([pass({ team: "future-team" })]);
assert.equal(unknown.own.attempted, 0);
assert.equal(unknown.opponent.attempted, 0);
assert.equal(unknown.unassigned.attempted, 1);
assert.equal(unknown.unassigned.located, 0);
assert.equal(run([pass({ playerJersey: null })]).players[0].name, "Unidentified player");
assert.equal(run([pass(), pass({ team: "Opp", x: 0.3, attributes: { receiver_x: 0.8, receiver_z: 0.5 } })]).players.length, 2, "same shirts on opposing sides stay separate");

const native = run([pass({ attributes: [{ label: "receiver_x", value: 0.2 }, { label: "receiver_z", value: 0.5 }, { label: "distance", value: 49 }] })]);
assert.equal(native.own.averageLengthMetres, 49);
assert.equal(native.own.providerDistanceCount, 1);
assert.equal(native.finalThirdPasses[0].distanceSource, "veo");
const invalidLength = run([pass({ attributes: { receiver_x: 0.2, receiver_z: 0.5, distance: -1 } })]);
assert.equal(invalidLength.own.estimatedDistanceCount, 1);
assert.equal(run([pass({ id: "same" }), pass({ id: "same" })]).own.attempted, 1);
assert.equal(run([{ eventType: "FootballShot" }]).available, false, "classic-only feeds cannot claim passing coverage");
assert.equal(compute({ status: "partial", matchEvents: { events: [pass()] } }, periods).available, false);
assert.equal(compute(null, periods).available, false);
for (const c of [third.own, native.own, entry.own]) {
  assert.equal(c.forward + c.sideways + c.backward, c.located);
  assert.equal(c.providerDistanceCount + c.estimatedDistanceCount, c.located);
  assert.ok(c.completedForward <= c.forward);
  assert.ok(c.finalThirdEntries + c.withinFinalThird <= c.completedLocated);
}
console.log("PASS: passing direction ±22° boundaries, halves/teams, third entries vs retention, failed passes, distances, coverage, identity separation, deduplication and unavailable feeds.");
