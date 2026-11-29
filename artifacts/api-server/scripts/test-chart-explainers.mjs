// Static coverage and content regression; no data writes or browser journey.
import assert from "node:assert/strict";
import { build } from "esbuild";
import ts from "typescript";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const web = path.join(root, "artifacts/bufc-hub/src");
const out = await mkdtemp(path.join(tmpdir(), "chart-info-"));
try {
  await build({ entryPoints: [path.join(web, "lib/chart-explainers.ts")], outfile: path.join(out, "help.mjs"), bundle: true, format: "esm", platform: "node", logLevel: "silent" });
  const { getChartExplanation: help, fallbackChartExplanation: fallback } = await import(pathToFileURL(path.join(out, "help.mjs")));
  const expected = [
    "Attacking momentum · pressure estimate", "Attacking-pressure share through the match",
    "Attacking-pressure share per match", "Season shot map", "Shots per match", "Goals per match",
    "Corners per match", "Possession share per match", "Possession minutes per match",
    "Completed passes per match", "Pass strings per match", "Possession won per match",
    "Where we have the ball — possession by third", "Passing style by club",
    "When our threat comes — match intervals", "When their threat comes — match intervals",
    "Match story at a glance", "Possession location", "Possession heat map", "Passing style",
    "Match events — us vs Opponent", "Shot timeline", "Set-piece pressure", "Box vs outside shots",
    "Veo-detected goal sequences", "Match-to-match distance", "Match timeline", "Match shape",
    "Legacy attacking momentum", "Legacy field tilt", "Total Distance (km)", "Distance Per Minute (m/min)",
    "High Speed Metres (>18 km/h)", "Very High Speed Metres (>25 km/h)", "Top Speed (m/s)",
    "Player Load", "Power Plays", "Accelerations / Decelerations >3m/s²", "Max Acceleration / Deceleration (m/s²)",
    "Match periods", "How the group is tracking", "Every player, against their own normal",
    "Marked-part timeline", "Minutes per part across sessions", "Training part comparison",
    "Results through the year", "Passing & possession", "Shots for & against", "When the goals come",
    "Goal DNA mix vs benchmark", "Physical season", "Testing profile — Player",
    "Squad ranking — 30m sprint", "Position groups — jump", "Sprint splits", "Speed types",
    "30m sprint — head to head", "Every test, side by side", "Improvement 2026 → 2027 — sprint",
  ];
  for (const title of expected) {
    const h = help(title);
    assert.ok(h, `Missing explanation: ${title}`);
    for (const key of ["shows", "read", "caution"]) assert.ok(h[key]?.length > 30, `Thin ${key}: ${title}`);
  }
  assert.match(help("Attacking momentum").caution, /heuristic/);
  assert.match(help("Attacking momentum").shows, /not xG|not.*chance/i);
  assert.match(help("Legacy field tilt").caution, /not silently recalculated/);
  assert.match(help("Top Speed").read, /not.*per-minute/);
  assert.match(help("Possession share").caution, /block/);
  assert.match(fallback("Unknown chart", "Recorded custom measure").shows, /Recorded custom/);
  assert.equal(help("Match links 13/72 linked"), undefined, "Do not label administration cards as charts");

  const stats = await readFile(path.join(web, "pages/SeasonStats.tsx"), "utf8");
  const sf = ts.createSourceFile("SeasonStats.tsx", stats, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let sharedCards = 0;
  function visit(n) {
    if (ts.isFunctionDeclaration(n) && n.name?.text === "ChartCard") {
      assert.match(n.getText(sf), /<ChartExplainer title=\{title\} content=\{tooltip\}/);
      sharedCards++;
    }
    ts.forEachChild(n, visit);
  }
  visit(sf);
  assert.equal(sharedCards, 1);
  for (const file of ["VeoInsights", "GpsInsights", "Testing", "SeasonReport"]) {
    assert.match(await readFile(path.join(web, `pages/${file}.tsx`), "utf8"), /ChartInfoTitle as CardTitle/);
  }
  const component = await readFile(path.join(web, "components/ChartExplainer.tsx"), "utf8");
  assert.match(component, /radix-popover-content-available-height/);
  for (const pattern of [/aria-label=\{`About/, /PopoverTrigger asChild/, /Close chart explanation/, /max-h-\[70svh\]/, /stopPropagation/]) assert.match(component, pattern);
  assert.match(await readFile(path.join(web, "components/training-gps/ui.tsx"), "utf8"), /startsWith\("chart-"\).*ChartExplainer/);
  for (const file of ["TeamMetricChart", "PlayerMetricHistoryChart", "PartComparisonChart"]) {
    assert.match(await readFile(path.join(web, `components/training-gps/${file}.tsx`), "utf8"), /<ChartExplainer/);
  }
  const panel = await readFile(path.join(web, "components/VeoReportPanel.tsx"), "utf8");
  assert.equal((panel.match(/<ChartExplainer /g) ?? []).length, 4);
  console.log(`PASS: ${expected.length} named chart explanations, shared Season Stats coverage, Veo/GPS/testing/report headings, training panels and accessible trigger structure.`);
} finally { await rm(out, { recursive: true, force: true }); }
