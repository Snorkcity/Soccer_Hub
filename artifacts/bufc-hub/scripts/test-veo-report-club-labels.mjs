// Render the real panel; capture chart props to exercise hover formatters without a browser.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const { build } = createRequire(new URL("../../api-server/package.json", import.meta.url))("esbuild");
const web = fileURLToPath(new URL("../", import.meta.url));
await mkdir(path.join(web, "node_modules/.cache"), { recursive: true });
const temp = await mkdtemp(path.join(web, "node_modules/.cache/veo-club-labels-"));
try {
  await build({
    stdin: {
      resolveDir: web, loader: "tsx",
      contents: `
        import React from "react";
        import { renderToStaticMarkup } from "react-dom/server";
        import { VeoReportPanel } from "./src/components/VeoReportPanel";
        import { state } from "panel-test-state";
        export { state };
        export function render(props, fetched) {
          state.charts = []; state.queries = []; state.fetched = fetched;
          return renderToStaticMarkup(<VeoReportPanel {...props} />);
        }
      `,
    },
    tsconfig: path.join(web, "tsconfig.json"),
    bundle: true, packages: "external", external: ["react", "react-dom/server"], platform: "node", format: "esm", jsx: "automatic",
    outfile: path.join(temp, "render.mjs"), logLevel: "silent",
    plugins: [{
      name: "panel-boundaries",
      setup(b) {
        b.onResolve({ filter: /^@workspace\/api-zod$/ },
          () => ({ path: path.resolve(web, "../../lib/api-zod/src/index.ts") }));
        b.onResolve({ filter: /^(panel-test-state|recharts|@workspace\/api-client-react|@\/contexts\/LeagueContext|@\/components\/ChartExplainer|@\/components\/veo\/(PassProgressionPanel|MatchReportOverview))$/ },
          ({ path }) => ({ path, namespace: "panel-test" }));
        b.onLoad({ filter: /.*/, namespace: "panel-test" }, ({ path: name }) => {
          if (name === "panel-test-state") return { contents: "export const state = { charts: [], queries: [], fetched: undefined };" };
          if (name === "@workspace/api-client-react") return { contents: `
            import { state } from "panel-test-state";
            export const getGetVeoReportStatsQueryKey = p => ["veo", p];
            export function useGetVeoReportStats(params, options) {
              state.queries.push({ params, options }); return { data: state.fetched };
            }` };
          if (name === "@/contexts/LeagueContext") return { contents: 'export const useActiveLeague = () => ({ leagueOptions: [{ id: 1, name: "ACT NPLW" }] });' };
          if (name === "recharts") return { contents: `
            import React from "react"; import { state } from "panel-test-state";
            const capture = kind => props => {
              state.charts.push({ kind, props }); return React.createElement("div", null, props.children);
            };
            export const BarChart = capture("BarChart"), Bar = capture("Bar"),
              XAxis = capture("XAxis"), YAxis = capture("YAxis"), CartesianGrid = capture("Grid"),
              Tooltip = capture("Tooltip"), ResponsiveContainer = capture("ResponsiveContainer"),
              ReferenceLine = capture("ReferenceLine"), LineChart = capture("LineChart"), Line = capture("Line");
          ` };
          const exported = name.split("/").at(-1);
          return { contents: `export const ${exported} = () => null;` };
        });
      },
    }],
  });
  const { render, state } = await import(pathToFileURL(path.join(temp, "render.mjs")));
  const snapshot = {
    linked: true, shots: { us: 5, them: 3 }, matchMinutes: 90,
    timeline: [
      { min: 5, us: true, type: "goal" }, { min: 10, us: true, type: "shot" },
      { min: 12, us: true, type: "corner" }, { min: 20, us: false, type: "goal" },
      { min: 22, us: false, type: "shot" }, { min: 25, us: false, type: "corner" },
    ],
    momentum: [{ min: 5, us: 3, them: -2 }],
    tilt: [{ min: 0, tiltDiff: 12, passDiff: 4 }, { min: 5, tiltDiff: -8, passDiff: -3 }],
    possession: { usMin: 30, themMin: 20, usPct: 60 },
    radar: [{ metric: "Shots", rawUs: 5, rawThem: 3, us: 62.5, them: 37.5 }],
    findings: [{ tone: "info", text: "Original source finding — unchanged." }],
  };
  const props = { leagueId: 1, matchRowId: 123, ownTeamName: "Canberra Croatia", opponent: "Tuggeranong" };
  const before = JSON.stringify(snapshot);
  for (const pressure of [false, true]) {
    const data = { ...snapshot, ...(pressure ? { attackingPressure: { note: "Original pressure estimate caveat." } } : {}) };
    for (const saved of [false, true]) {
      const html = render({ ...props, ...(saved ? { preloaded: data } : {}) },
        saved ? { linked: false } : data);
      assert.doesNotMatch(html, /Belconnen/);
      for (const [minute, club, event] of [
        [5, props.ownTeamName, "GOAL"], [10, props.ownTeamName, "shot"], [12, props.ownTeamName, "corner"],
        [20, props.opponent, "GOAL"], [22, props.opponent, "shot"], [25, props.opponent, "corner"],
      ]) assert.ok(html.includes(`<title>${minute}&#x27; — ${club} ${event}</title>`), `${club} ${event} timeline title`);
      assert.match(html, /Canberra Croatia above, Tuggeranong below/);
      assert.match(html, /Shots · Canberra Croatia v Tuggeranong/);
      assert.match(html, /60% Canberra Croatia/);
      assert.match(html, /above the line is Canberra Croatia pressure, below is Tuggeranong pressure/);
      assert.match(html, /Match shape — Canberra Croatia share/);
      assert.match(html, /Original source finding — unchanged/);
      if (pressure) assert.match(html, /Original pressure estimate caveat/);
      assert.deepEqual(state.charts.filter(c => c.kind === "Bar").map(c => c.props.name), [props.ownTeamName, props.opponent]);
      const [momentum, tilt] = state.charts.filter(c => c.kind === "Tooltip").map(c => c.props);
      assert.deepEqual(momentum.formatter(-2, props.opponent), ["2.0", props.opponent]);
      assert.deepEqual(momentum.formatter(3, props.ownTeamName), ["3.0", props.ownTeamName]);
      assert.deepEqual(tilt.formatter(12, "Pressure share"), ["Canberra Croatia +12", "Pressure share"]);
      assert.deepEqual(tilt.formatter(-8, "Pressure share"), ["Tuggeranong +8", "Pressure share"]);
      assert.deepEqual(tilt.formatter(0, "Pressure share"), ["0", "Pressure share"]);
      assert.equal(state.queries[0].options.query.enabled, !saved, "Snapshots must not request live data");
    }
  }
  assert.equal(JSON.stringify(snapshot), before, "Rendering must not rewrite frozen evidence");
  assert.equal(render(props, { linked: false }), "", "Unlinked reports remain hidden");
  const parent = await readFile(path.join(web, "src/components/MatchReportTab.tsx"), "utf8");
  assert.equal((parent.match(/ownTeamName=\{report\.header\.clubName\?\.trim\(\) \|\| "Your team"\}/g) ?? []).length, 2,
    "Live and saved reports use their own report header, with neutral fallback for old snapshots");
  assert.match(parent, /model\?\.veo != null &&/);
  assert.match(parent, /preloaded=\{model\.veo\}/);
  console.log("PASS: non-Belconnen timeline titles, chart names, tooltip formatters and captions; current/legacy charts; live/frozen evidence and source copy.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
