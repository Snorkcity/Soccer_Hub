// Pure, non-mutating regressions: no accounts, database writes or Veo requests.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const out = await mkdtemp(path.join(tmpdir(), "veo-pressure-"));
try {
  const entries = {
    engine: fileURLToPath(new URL("../../../lib/api-zod/src/attackingPressure.ts", import.meta.url)),
    adapter: fileURLToPath(new URL("../src/lib/veoAttackingPressure.ts", import.meta.url)),
  };
  await build({ entryPoints: entries, bundle: true, platform: "node", format: "esm", outdir: out, logLevel: "silent" });
  const { computeAttackingPressure: calc, shotLocationThreat: quality } = await import(pathToFileURL(path.join(out, "engine.js")));
  const { buildVeoAttackingPressure: adapt } = await import(pathToFileURL(path.join(out, "adapter.js")));
  const periods = [{ id: 1, start: 0, duration: 30 }, { id: 2, start: 30, duration: 30 }, { id: 3, start: 60, duration: 20 }];
  const e = (overrides = {}) => ({ period: 1, seconds: 60, own: true, type: "shot", x: .1, z: .5, ...overrides });
  const run = (events, more = {}) => calc({ events, periods, source: "rich", ...more });
  const nearly = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
  assert.ok(quality(.06, .5) > quality(.18, .5));
  assert.ok(quality(.18, .5) > quality(.35, .5));
  assert.ok(quality(.1, .5) > 10 * quality(.1, .03));
  nearly(quality(.1, .2), quality(.1, .8));
  for (const p of [[null, .5], [NaN, .5], [-1, .5], [1.1, .5], [.1, Infinity]]) assert.equal(quality(...p), null);
  for (let x = 0; x <= 1; x += .05) for (let z = 0; z <= 1; z += .05) assert.ok(quality(x, z) >= 0 && quality(x, z) <= 100);

  const ordinaryPasses = Array.from({ length: 300 }, (_, i) => e({ seconds: i * 3, own: false, type: "pass", successful: true, x: .65, z: .5, endX: .55, endZ: .5 }));
  const neutral = run(ordinaryPasses);
  assert.deepEqual(neutral.totals, { us: 0, them: 0 });
  const one = run([e()]);
  assert.ok(one.totals.us > 0 && one.totals.them === 0);
  assert.deepEqual(run([e(), ...ordinaryPasses]).totals, one.totals);
  const wide = run(Array.from({ length: 8 }, (_, i) => e({ own: false, seconds: 180 + i * 60, x: .3, z: .03 })));
  assert.ok(wide.totals.them < one.totals.us, "Eight distant, wide shot labels must not outweigh one close central attempt");
  const penalty = run([e({ type: "penalty" }), e({ seconds: 61 }), e({ type: "goal", seconds: 62, x: 0 })]);
  assert.equal(penalty.totals.us, 60);
  assert.equal(penalty.goals.length, 1);
  nearly(run([e(), e({ type: "goal", seconds: 61, x: 0 })]).totals.us, one.totals.us);
  nearly(run([e({ type: "corner", seconds: 58 }), e({ type: "goal", seconds: 59.9 }), e({ seconds: 60.1 })]).totals.us, one.totals.us);
  assert.equal(run([e({ type: "goal", x: 0 })]).totals.us, 7, "Never infer shot quality from a goal's endpoint");
  nearly(run([e(), e({ seconds: 62 }), e({ seconds: 64 })]).totals.us, one.totals.us);
  assert.equal(run([e({ own: null })]).totals.them, 0);

  const entry = e({ type: "pass", successful: true, x: .3, endX: .08, endZ: .5 });
  assert.ok(run([entry]).totals.us > 0);
  assert.equal(run([{ ...entry, successful: false }]).totals.us, 0);
  assert.equal(run([{ ...entry, endX: null }]).totals.us, 0);
  assert.equal(run([entry], { source: "classic" }).totals.us, 0);
  assert.equal(run([e({ type: "throw" })]).totals.us, 0);
  const late = run([e({ seconds: 1790 })]);
  assert.ok(late.rows.filter(r => r.periodId === 2).every(r => r.us === 0 && r.them === 0));
  assert.equal(late.rows.length, 80);
  assert.ok(late.rows.every(r => r.min < 80));
  assert.equal(run([e({ seconds: 1802 })]).totals.us, 0);
  assert.equal(run([]).mode, "unavailable");
  assert.deepEqual(run([]).rows, []);

  const rawPeriod = [{ own_side: "left", duration: 1800, timeframe: [14, 1814] }];
  const classic = (o = {}) => ({ event_type: "FootballShot", team: "Own", period_id: 1, period_time_ms: 60000, x: .9, z: .5, ...o });
  const rich = (o = {}) => ({ eventType: "FootballShot", team: "Own", periodId: 1, periodTimeMs: 60000, x: .9, z: .5, ...o });
  const bundle = events => ({ status: "complete", matchEvents: { events } });
  const basic = adapt([classic()], rawPeriod, "ACT NPLM");
  const full = adapt([classic()], rawPeriod, "ACT NPLM", bundle([rich()]));
  nearly(basic.totals.us, full.totals.us);
  nearly(adapt([classic({ team: "Opponent", x: .1 })], rawPeriod).totals.them, basic.totals.us);
  nearly(adapt([classic({ x: .1 })], [{ ...rawPeriod[0], own_side: "right" }]).totals.us, basic.totals.us);
  nearly(adapt([], [{ ...rawPeriod[0], own_side: "right" }], null, bundle([rich({ x: .1 })])).totals.us, basic.totals.us);
  assert.equal(adapt([classic()], [{ duration: 1800 }]).mode, "event-only");
  assert.equal(adapt([classic({ period_time_ms: null })], rawPeriod).mode, "unavailable");
  assert.equal(adapt([classic({ period_time_ms: -1 })], rawPeriod).mode, "unavailable");
  assert.equal(adapt([classic({ team: "unknown" })], rawPeriod).totals.them, 0);
  assert.equal(adapt([classic()], rawPeriod, null, { ...bundle([rich()]), status: "partial" }).mode, "classic-located");
  assert.equal(full.totals.us, basic.totals.us, "Do not sum duplicate classic and rich feeds");
  const pass = rich({ eventType: "pass", x: .6, outcome: 1, attributes: [{ label: "receiver_x", value: .94 }, { label: "receiver_z", value: .5 }] });
  assert.ok(adapt([], rawPeriod, null, bundle([pass])).totals.us > 0, "Normalise receiver coordinates too");
  assert.equal(adapt([], [{ duration: 1800 }], null, bundle([pass])).totals.us, 0, "Unknown direction cannot create a box entry");
  const missing = adapt([classic({ x: null, z: null })], rawPeriod);
  assert.equal(missing.coverage.locatedUs, 0);
  assert.equal(missing.totals.us, 7);
  assert.equal(adapt([classic({ x: false, z: " " })], rawPeriod).coverage.locatedUs, 0);
  assert.match(missing.note, /Unknown shot locations/);
  assert.match(missing.note, /not xG/);
  const thirds = adapt([classic({ period_id: 3, period_time_ms: 60000 })],
    [...rawPeriod, { ...rawPeriod[0], duration: 1826 }, { ...rawPeriod[0], duration: 1165 }]);
  nearly(thirds.contributions[0].min, 61 + 26 / 60);
  assert.ok(thirds.rows.at(-1).min < 80);
  assert.equal(adapt([classic({ period_id: 3 })], [rawPeriod[0], {}, rawPeriod[0]]).mode, "unavailable");
  console.log("PASS: geometry, ordinary possession, wide attempts, deduplication, source fallback, team/direction, receiver coordinates, missing data and thirds.");
} finally {
  await rm(out, { recursive: true, force: true });
}
