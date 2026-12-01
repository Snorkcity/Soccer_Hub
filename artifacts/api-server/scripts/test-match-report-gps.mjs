import assert from "node:assert/strict";
import { build } from "esbuild";
const output = await build({
  entryPoints: ["artifacts/api-server/src/lib/matchReportGpsMetrics.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
});
const { matchReportGpsPlayer: player, matchReportGpsHighlights: highlights } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString("base64")}`
);
const raw = { name: "Synthetic A", minsPlayed: "80", distanceKm: "8", sprintDistanceM: "450",
  distanceZone5Km: ".035", topSpeedMs: "8", accelCount34: "4", accelCountOver4: "2",
  decelCount34: "5", decelCountOver4: "3" };
const a = player(raw, "Defender");
assert.equal(a.veryHighSpeedM, 35);
assert.equal(a.topSpeedKmh, 28.8);
assert.equal(a.accelerations, 6);
assert.equal(a.decelerations, 8);
assert.equal(a.mPerMin, 100);
const b = player({ ...raw, name: "Synthetic B", distanceKm: null, sprintDistanceM: "0",
  distanceZone5Km: null, topSpeedMs: "9", accelCountOver4: null, decelCount34: null }, null);
assert.equal(b.accelerations, null, "Missing second band cannot become a partial count");
assert.equal(b.decelerations, null);
const result = highlights([a, b]);
const get = key => result.find(m => m.key === key);
assert.equal(get("distance").value, 8);
assert.equal(get("distance").measuredPlayers, 1);
assert.equal(get("hsm").value, 450);
assert.equal(get("hsm").measuredPlayers, 2, "Observed zero counts towards coverage");
assert.equal(get("topSpeed").value, 32.4, "Maximum speed, never sum or average");
assert.equal(get("vhs").value, 35);
assert.equal(get("accelerations").value, 6);
assert.ok(highlights([]).every(m => m.value === null && m.measuredPlayers === 0));
const missing = player({ ...raw, distanceKm: "", topSpeedMs: NaN, sprintDistanceM: -5 }, null);
assert.equal(missing.distanceKm, null);
assert.equal(missing.topSpeedKmh, null);
assert.equal(missing.sprintDistanceM, null);
console.log("PASS GPS report metrics: HSM/VHS units, max speed, complete effort bands, minutes, nulls, measured zeros and partial coverage.");
