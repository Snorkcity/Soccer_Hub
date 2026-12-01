import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { build } = createRequire(new URL("../../api-server/package.json", import.meta.url))("esbuild");
const output = await build({
  entryPoints: ["artifacts/bufc-hub/src/lib/pressureScale.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
});
const { pressureExtent } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString("base64")}`
);
assert.equal(pressureExtent([]), 10);
assert.equal(pressureExtent([{ us: 0, them: 0 }]), 10);
assert.equal(pressureExtent([{ us: 0.1, them: -0.2 }]), 10, "Tiny swings retain floor");
assert.equal(pressureExtent([{ us: 13, them: -21 }]), 25, "Both signs contribute to symmetric range");
assert.ok(pressureExtent([{ us: 100, them: -100 }]) >= 100, "Never clips peaks");
assert.equal(pressureExtent([{ us: NaN, them: null }]), 10);
console.log("PASS pressure scale: symmetric zero-centred range, floor, padding, missing values and no clipping.");
