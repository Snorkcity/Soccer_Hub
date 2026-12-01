import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { build } = createRequire(new URL("../../api-server/package.json", import.meta.url))("esbuild");
const output = await build({
  entryPoints: ["artifacts/bufc-hub/src/components/veo/passComparison.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
});
const { pairShare, resolveOrientation, fmtPct, progressiveValue, progressiveAvgGain } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString("base64")}`
);
for (const [a, b] of [[null, 3], [3, undefined], [NaN, 3], [3, Infinity], [-1, 3]]) {
  assert.equal(pairShare(a, b), null);
}
assert.deepEqual(pairShare(0, 0), { left: 0, right: 0, bothZero: true });
assert.deepEqual(pairShare(1, 3), { left: 25, right: 75, bothZero: false });
assert.deepEqual(pairShare(0, 3), { left: 0, right: 100, bothZero: false });
assert.deepEqual(resolveOrientation("Home"), { ownLeft: true, verified: true });
assert.deepEqual(resolveOrientation("Away"), { ownLeft: false, verified: true });
assert.deepEqual(resolveOrientation(null), { ownLeft: true, verified: false });
assert.deepEqual(resolveOrientation(undefined), { ownLeft: true, verified: false });
assert.equal(fmtPct(0, 0), "—");
assert.equal(fmtPct(3, 4), "75.0%");
assert.equal(progressiveValue({ completedLocated: 1 }), null, "Old saved reports have no model");
assert.equal(progressiveValue({ completedLocated: 0, progressiveCompleted: 0 }), null);
assert.equal(progressiveValue({ completedLocated: 5, progressiveCompleted: 0 }), 0);
assert.equal(progressiveAvgGain({ completedLocated: 5, progressiveCompleted: 0, progressiveGainMetres: 0 }), null);
assert.equal(progressiveAvgGain({ completedLocated: 5, progressiveCompleted: 2, progressiveGainMetres: 50 }), 25);
console.log("PASS pass comparison: verified home/away orientation, unknown order, zero, missing and invalid bars, percentages.");
