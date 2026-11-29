// Generate the exact download/email output from captured development snapshots.
// Run verify-football-reports.mjs first. Outputs remain ignored local artifacts.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
const dir = "generated-artifacts/football-evidence";
const bundlePath = `${dir}/deck-builder.mjs`;
await build({ entryPoints: ["artifacts/bufc-hub/src/lib/matchReportPptx.ts"],
  bundle: true, platform: "node", format: "esm", outfile: bundlePath, logLevel: "silent" });
const { generateFootballMatchReport } = await import(pathToFileURL(`${process.cwd()}/${bundlePath}`));
const inputs = (await fs.readdir(dir)).filter(f => /^(live-\d+|saved)\.json$/.test(f));
assert.ok(inputs.length, "Capture real development reports first");
for (const file of inputs) {
  const model = JSON.parse(await fs.readFile(`${dir}/${file}`, "utf8"));
  if (!model.report?.header) continue;
  const result = await generateFootballMatchReport(model, undefined, "base64");
  const buffer = Buffer.from(result.base64, "base64");
  assert.equal(buffer.subarray(0, 2).toString(), "PK");
  await fs.writeFile(`${dir}/${file.replace(".json", ".pptx")}`, buffer);
  assert.deepEqual(JSON.parse(await fs.readFile(`${dir}/${file}`, "utf8")), model, "Deck generation must not mutate frozen evidence");
}
const legacy = JSON.parse(await fs.readFile(`${dir}/${inputs.find(f => f.startsWith("live-"))}`, "utf8"));
for (const badge of [...legacy.veo.overview.attacking, ...legacy.veo.overview.defending, ...legacy.veo.overview.distribution]) {
  delete badge.opponent; delete badge.breakdown;
}
const old = await generateFootballMatchReport(legacy, undefined, "base64");
await fs.writeFile(`${dir}/legacy.pptx`, Buffer.from(old.base64, "base64"));
console.log(`PASS generated download/email decks from ${inputs.length} frozen snapshots plus a legacy snapshot without live evidence requests.`);
