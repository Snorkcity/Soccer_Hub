// Read-only rendering checks for report orientation, evidence and theme isolation.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const web = path.join(root, "artifacts/bufc-hub");
await mkdir(path.join(web, "node_modules/.cache"), { recursive: true });
const temp = await mkdtemp(path.join(web, "node_modules/.cache/report-presentation-"));
try {
  await build({
    stdin: {
      resolveDir: web,
      loader: "tsx",
      contents: `
        import React from "react";
        import { renderToStaticMarkup } from "react-dom/server";
        import { MatchReportIdentity } from "./src/components/report/MatchReportIdentity";
        import { MatchReportOverview } from "./src/components/veo/MatchReportOverview";
        export const identity = report => renderToStaticMarkup(<MatchReportIdentity report={report} />);
        export const overview = data => renderToStaticMarkup(<MatchReportOverview data={data} />);
      `,
    },
    tsconfig: path.join(web, "tsconfig.json"),
    bundle: true, packages: "external", platform: "node", format: "esm", jsx: "automatic",
    outfile: path.join(temp, "render.mjs"), logLevel: "silent",
  });
  const { identity, overview } = await import(pathToFileURL(path.join(temp, "render.mjs")));
  const report = {
    header: { clubName: "Our Club", opponent: "Other Club", goalsScored: 2, goalsConceded: 1, homeAway: "H" },
    goals: [
      { ours: true, scorer: "Our Scorer", minute: 12 },
      { ours: false, scorer: "Their Scorer", minute: null },
    ],
  };
  for (const homeAway of ["H", "A", null]) {
    const html = identity({ ...report, header: { ...report.header, homeAway } });
    const ourList = html.indexOf('data-testid="list-our-scorers"');
    const theirList = html.indexOf('data-testid="list-conceded-scorers"');
    assert.equal(ourList < theirList, homeAway !== "A", "Scorer lists follow home/away score orientation");
    assert.match(html, new RegExp(homeAway === "A" ? "Score Other Club 1, Our Club 2" : "Score Our Club 2, Other Club 1"));
    assert.match(html, /1 goal without a scorer record/);
    assert.match(html, /min unknown/);
    assert.match(html, /Source: official Hub match record/);
    if (homeAway == null) assert.match(html, /Home\/away unknown/);
  }
  const badge = { key: "goals", label: "Goals", value: 0, source: "Hub official",
    detail: "Coverage is incomplete", opponent: { name: "Other Club", value: null, source: "Not recorded" } };
  const data = { available: true, warning: "Tagging may miss actions",
    attacking: [badge], defending: [], distribution: [], conversion: [{ key: "overall", label: "Overall", goals: 1, attempts: 0 }],
    passZones: [], locatedPasses: null, completedPasses: null };
  const html = overview(data);
  for (const evidence of ["Hub official", "Coverage is incomplete", "Other Club", "No data",
    "Tagging may miss actions", "Inconsistent counts", "No located pass data", "Small attempt counts"]) {
    assert.ok(html.includes(evidence), `Evidence stays visible: ${evidence}`);
  }
  assert.doesNotMatch(html, /NaN|Infinity/);
  const css = await readFile(path.join(web, "src/index.css"), "utf8");
  const scoped = css.slice(css.indexOf("/* ── Match report analyst palette"));
  assert.match(scoped, /\.report-scope\s*\{/);
  assert.doesNotMatch(scoped, /:root|\.dark\s*\{|html\s*\{|body\s*\{/);
  assert.match(css, /font-size: 125%/, "Approved tablet size stays intact");
  const badges = await readFile(path.join(web, "src/components/veo/MatchReportOverview.tsx"), "utf8");
  assert.match(badges, /DialogContent className="report-scope/);
  assert.match(badges, /text-unassigned-/);
  assert.match(badges, /triggerRef\.current\?\.focus\(\)/);
  console.log("PASS report presentation: home/away/unknown scorer orientation; missing and zero evidence; scoped theme, badge portal and focus restoration; approved tablet size.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
