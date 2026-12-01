import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, AlertTriangle, ChevronDown } from "lucide-react";
import type { VeoFinalThirdPass, VeoPassProgression, VeoPassProgressionCounts, VeoPassProgressionPlayer } from "@workspace/api-client-react";
import { ChartExplainer } from "@/components/ChartExplainer";
import { cn } from "@/lib/utils";
import { ComparisonHeading, PairRow, type PairSide } from "./PassComparison";
import { PROGRESSIVE_CAUTION, PROGRESSIVE_SHOWS, PROGRESSIVE_THRESHOLDS, progressiveAvgGain, progressiveValue, resolveOrientation, type HomeAway } from "./passComparison";

type Side = "own" | "opponent" | "unassigned";
type SortKey = "name" | "finalThirdEntries" | "completedForward" | "forward" | "withinFinalThird" | "sideways" | "backward" | "unknown" | "completed" | "attempted" | "averageLengthMetres" | "averageEntryLengthMetres" | "progressiveCompleted" | "progressiveAvgGain";
type Sort = { key: SortKey; dir: "asc" | "desc" } | null;

const unknownCount = (c: VeoPassProgressionCounts) => Math.max(0, c.attempted - c.forward - c.sideways - c.backward);
const hasLocated = (c: VeoPassProgressionCounts) => c.located > 0;
const hasCompletedLocated = (c: VeoPassProgressionCounts) => c.completedLocated > 0;
const COMPLETED_KEYS = ["completedForward", "finalThirdEntries", "withinFinalThird"];
const DIRECTION_KEYS = ["forward", "sideways", "backward"];
const distanceSourceText = (c: VeoPassProgressionCounts) =>
  c.providerDistanceCount + c.estimatedDistanceCount > 0 ? `${c.providerDistanceCount} Veo · ${c.estimatedDistanceCount} est.` : "no lengths";
const fmtClock = (sec: number | null) => {
  if (sec == null || Number.isNaN(sec)) return "—";
  const t = Math.max(0, Math.round(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
const fmtLen = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? "—" : `${v.toFixed(1)} m`);
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—");

function val(p: VeoPassProgressionPlayer, k: SortKey): number | string | null {
  const c = p.counts;
  if (k === "name") return p.name;
  if (k === "unknown") return unknownCount(c);
  if (k === "progressiveCompleted") return progressiveValue(c);
  if (k === "progressiveAvgGain") return progressiveAvgGain(c);
  if (k === "averageLengthMetres" || k === "averageEntryLengthMetres") return c[k];
  if (DIRECTION_KEYS.includes(k)) return hasLocated(c) ? (c[k as keyof VeoPassProgressionCounts] as number) : null;
  if (COMPLETED_KEYS.includes(k)) return hasCompletedLocated(c) ? (c[k as keyof VeoPassProgressionCounts] as number) : null;
  return c[k as "completed" | "attempted"];
}

function descNullLast(a: number | string | null, b: number | string | null) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return (b as number) - (a as number);
}

function defaultCompare(a: VeoPassProgressionPlayer, b: VeoPassProgressionPlayer) {
  return descNullLast(val(a, "finalThirdEntries"), val(b, "finalThirdEntries"))
    || descNullLast(val(a, "completedForward"), val(b, "completedForward"))
    || a.name.localeCompare(b.name);
}

const explanation = {
  shows: "Pass direction and attacking-third penetration from Veo pass events with locations. Each located pass is classed forward, sideways or backward using the attacking direction for its period. Sideways means within ±22° of directly square across the pitch. Final-third entries are completed passes that start outside the attacking third and are received inside it; within-final-third passes start and end inside it. The two never overlap. " + PROGRESSIVE_SHOWS,
  read: "Lead with final-third entries and completed forward passes, not raw volume. Compare forward attempted with completed forward to see how often forward intent arrived. Coverage shows how many attempts and completions had usable coordinates; percentages and averages use only those. Angles always come from Veo coordinates scaled to a nominal 105 x 68 m pitch. Pass lengths use the distance Veo supplies on the event when present; otherwise they are estimated from the same nominal-pitch coordinates. Each team shows how many lengths came from Veo versus estimates. Open the final-third pass list to see each entry with its own length and source.",
  caution: "Direction is not quality: a forward pass is not proven to break a line, and there is no xG or weighted score here. Receiver coordinates are often missing for failed passes, so many incomplete passes cannot be classed. Direction is unknown when locations or period direction are missing. Denominators are observed events only and may differ from Veo's own summary totals. Estimated lengths depend on the nominal pitch, not the real ground size. Completed-pass counts show a dash when no completed pass was located. Unassigned events are kept apart, never folded into either team. " + PROGRESSIVE_CAUTION,
};

function Comparison({ data, ownName, oppName, homeAway, compact }: { data: VeoPassProgression; ownName: string; oppName: string; homeAway: HomeAway; compact?: boolean }) {
  const { ownLeft, verified } = resolveOrientation(homeAway);
  const ownColor = "hsl(var(--team-us, var(--chart-1)))", oppColor = "hsl(var(--team-them, 6 72% 64%))";
  const L = ownLeft ? { c: data.own, name: ownName, color: ownColor, id: "own" } : { c: data.opponent, name: oppName, color: oppColor, id: "opponent" };
  const R = ownLeft ? { c: data.opponent, name: oppName, color: oppColor, id: "opponent" } : { c: data.own, name: ownName, color: ownColor, id: "own" };
  const lTag = verified ? "Home" : ownLeft ? "Club" : "";
  const rTag = verified ? "Away" : "Opponent";
  const cmp = (c: VeoPassProgressionCounts, n: number): PairSide => hasCompletedLocated(c) ? { value: n, display: n } : { value: null, display: "—" };
  const dir = (c: VeoPassProgressionCounts, n: number): PairSide => hasLocated(c) ? { value: n, display: n } : { value: null, display: "—" };
  const row = (id: string, label: string, f: (c: VeoPassProgressionCounts) => PairSide, opts: { bar?: boolean; strong?: boolean } = {}) =>
    <PairRow id={id} label={label} left={f(L.c)} right={f(R.c)} leftColor={L.color} rightColor={R.color} bar={opts.bar ?? true} strong={opts.strong} />;
  const head = (s: { c: VeoPassProgressionCounts; name: string; color: string; id: string }, tag: string, align: "left" | "right") => (
    <div className={cn("min-w-0", align === "right" && "text-right")} data-testid={`summary-pass-progression-${s.id}`}>
      <div className={cn("flex items-start gap-1.5", align === "right" && "justify-end")}>
        {align === "left" && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />}
        <h4 className="break-words font-semibold leading-tight [overflow-wrap:anywhere]" data-testid={`text-compare-team-${align}`}>{s.name}</h4>
        {align === "right" && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />}
      </div>
      {tag && <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground" data-testid={`text-compare-side-${align}`}>{tag}</div>}
      <div className="font-mono text-[11px] text-muted-foreground break-words" data-testid={`text-coverage-${s.id}`}>located {s.c.located}/{s.c.attempted} att · {s.c.completedLocated}/{s.c.completed} cmp</div>
    </div>
  );
  return (
    <div className="rounded-md border bg-background/40 p-3" data-testid="compare-pass-progression">
      <div className="grid grid-cols-2 gap-3 border-b pb-2">{head(L, lTag, "left")}{head(R, rTag, "right")}</div>
      {!verified && <p className="pt-2 text-center text-[11px] text-muted-foreground" data-testid="text-compare-orientation-unknown">Home/away not recorded: club shown left, opponent right.</p>}
      <ComparisonHeading testid="heading-compare-penetration">Penetration</ComparisonHeading>
      {row("entries", "Final-third entries", (c) => ({ ...cmp(c, c.finalThirdEntries), context: c.averageEntryLengthMetres != null ? `avg entry ${fmtLen(c.averageEntryLengthMetres)}` : undefined }), { strong: true })}
      {row("completed-forward", "Completed forward", (c) => ({ ...cmp(c, c.completedForward), context: !hasCompletedLocated(c) ? "no completions located" : hasLocated(c) && c.forward > 0 ? `of ${c.forward} att · ${pct(c.completedForward, c.forward)}` : "no forward attempts classed" }), { strong: true })}
      {row("progressive", "Progressive completed", (c) => { const v = progressiveValue(c), g = progressiveAvgGain(c); return { value: v, display: v ?? "—", context: v == null ? "not available" : g != null ? `avg gain ${fmtLen(g)}` : "avg gain —" }; }, { strong: true })}
      {row("within", "Within final third", (c) => cmp(c, c.withinFinalThird))}
      <ComparisonHeading testid="heading-compare-direction">Direction (attempted, located)</ComparisonHeading>
      {row("forward", "Forward", (c) => dir(c, c.forward))}
      {row("sideways", "Sideways", (c) => dir(c, c.sideways))}
      {row("backward", "Backward", (c) => dir(c, c.backward))}
      {row("unknown", "Unknown direction", (c) => ({ value: unknownCount(c), display: unknownCount(c) }), { bar: false })}
      {!compact && <>
        <ComparisonHeading testid="heading-compare-volume">Volume and accuracy</ComparisonHeading>
        {row("completion", "Completed passes", (c) => ({ value: c.completed, display: c.completed, context: `of ${c.attempted} attempted` }), { bar: false })}
        {row("accuracy", "Pass accuracy", (c) => ({ value: null, display: pct(c.completed, c.attempted) }), { bar: false })}
        {row("length", "Avg pass length", (c) => ({ value: null, display: fmtLen(c.averageLengthMetres), context: distanceSourceText(c) }), { bar: false })}
      </>}
      <p className="pt-2 text-center text-[11px] text-muted-foreground">Bars show share of comparable counts only; more is not automatically better. A dash means no located evidence. An empty bar means missing comparison data or both counts are zero. Progressive = forward gain by starting third (over 20 / 15 / 10 m), not proof of a line break. Nominal 105 x 68 m pitch.</p>
    </div>
  );
}

const COLS: { key: SortKey; label: string; title: string }[] = [
  { key: "finalThirdEntries", label: "F3 entries", title: "Completed passes from outside, received inside the final third" },
  { key: "completedForward", label: "Cmp fwd", title: "Completed forward passes" },
  { key: "forward", label: "Fwd att", title: "Forward passes attempted (located)" },
  { key: "progressiveCompleted", label: "Prog", title: `Progressive completed: forward and gaining ${PROGRESSIVE_THRESHOLDS} (by starting third)` },
  { key: "progressiveAvgGain", label: "Prog gain m", title: "Average forward pitch-axis gain per progressive pass (m)" },
  { key: "withinFinalThird", label: "Within F3", title: "Completed passes with both ends inside the final third" },
  { key: "sideways", label: "Side", title: "Sideways attempted, within ±22° of square" },
  { key: "backward", label: "Back", title: "Backward attempted" },
  { key: "unknown", label: "Unknown", title: "Attempts without classifiable direction" },
  { key: "completed", label: "Cmp", title: "Completed passes" },
  { key: "attempted", label: "Att", title: "Attempted passes" },
  { key: "averageLengthMetres", label: "Avg pass m", title: "Average pass length in metres: Veo-supplied distance where available, otherwise nominal-pitch estimate" },
  { key: "averageEntryLengthMetres", label: "Avg entry m", title: "Average final-third entry length in metres: Veo-supplied where available, otherwise estimated" },
];

type DetailFilter = "all" | "entry" | "within";

function FinalThirdDetails({ passes, scopeLabel }: { passes: VeoFinalThirdPass[]; scopeLabel: string }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<DetailFilter>("all");
  const entries = passes.filter((p) => p.entry).length;
  const rows = useMemo(() => passes
    .filter((p) => filter === "all" || (filter === "entry" ? p.entry : !p.entry))
    .sort((a, b) => Number(b.entry) - Number(a.entry) || a.periodId - b.periodId
      || (a.periodSeconds ?? Number.POSITIVE_INFINITY) - (b.periodSeconds ?? Number.POSITIVE_INFINITY)), [passes, filter]);
  const who = (n: string, j: string | null) => <><span className="font-medium">{n}</span>{j && <span className="ml-1 font-mono text-xs text-muted-foreground">#{j}</span>}</>;
  return (
    <div className="rounded-md border" data-testid="details-final-third-passes">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="toggle-final-third-passes"
        className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span><span className="font-semibold">Final-third passes, one by one</span> <span className="text-muted-foreground">· {scopeLabel}: {entries} entries, {passes.length - entries} within</span></span>
        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-2 border-t p-3">
          <div role="radiogroup" aria-label="Final-third pass type" className="flex flex-wrap gap-1.5">
            {([["all", "All"], ["entry", "Entries"], ["within", "Within third"]] as const).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)} data-testid={`filter-final-third-${id}`}
                className={cn("min-h-9 rounded-md border px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filter === id ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>{label}</button>
            ))}
          </div>
          {rows.length === 0 ? (
            <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground" data-testid="empty-final-third-passes">No completed final-third passes located for this scope.</p>
          ) : (
            <div className="max-w-full overflow-x-auto rounded-md border">
              <table className="w-full text-sm" data-testid="table-final-third-passes">
                <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left font-semibold">Type</th>
                    <th scope="col" className="px-3 py-2 text-left font-semibold">Passer</th>
                    <th scope="col" className="px-3 py-2 text-left font-semibold">Receiver</th>
                    <th scope="col" className="whitespace-nowrap px-2.5 py-2 text-right font-semibold" title="Period number and clock within that period, not cumulative match minute">Period · clock</th>
                    <th scope="col" className="whitespace-nowrap px-2.5 py-2 text-right font-semibold">Length</th>
                    <th scope="col" className="px-2.5 py-2 text-left font-semibold">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((p) => (
                    <tr key={p.key} className="bg-background" data-testid={`row-final-third-${p.key}`}>
                      <td className="whitespace-nowrap px-3 py-1.5">
                        <span className={cn("rounded border px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide", p.entry ? "border-primary/50 bg-primary/15 text-primary" : "text-muted-foreground")}>{p.entry ? "Entry" : "Within"}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5">{who(p.passerName, p.passerJersey)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">{who(p.receiverName, p.receiverJersey)}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono text-[13px] tabular-nums">P{p.periodId} · {fmtClock(p.periodSeconds)}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono text-[13px] tabular-nums">{fmtLen(p.lengthMetres)}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-xs">{p.distanceSource === "veo" ? "Veo distance" : <span className="text-muted-foreground">Estimated</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">Clock is time within the period, not match minute. Estimated lengths use a nominal 105 x 68 m pitch.</p>
        </div>
      )}
    </div>
  );
}

export function PassProgressionPanel({ data, ownTeamName: ownProp, opponent, compact, homeAway }: { data: VeoPassProgression | null | undefined; ownTeamName: string; opponent?: string | null; compact?: boolean; homeAway?: HomeAway }) {
  const ownTeamName = data?.ownTeamName || ownProp;
  const ha: HomeAway = homeAway !== undefined ? homeAway : data?.ownHomeAway;
  const [side, setSide] = useState<Side>("own");
  const [sort, setSort] = useState<Sort>(null);
  const oppName = opponent || "Opponent";
  const tol = data?.sidewaysToleranceDegrees ?? 22;

  const rows = useMemo(() => {
    const list = (data?.players ?? []).filter((p) => p.side === side);
    if (!sort) return [...list].sort(defaultCompare);
    return [...list].sort((a, b) => {
      const va = val(a, sort.key), vb = val(b, sort.key);
      if (va == null && vb == null) return defaultCompare(a, b);
      if (va == null) return 1;
      if (vb == null) return -1;
      const r = typeof va === "string" ? va.localeCompare(String(vb)) : (va as number) - (vb as number);
      return (sort.dir === "asc" ? r : -r) || defaultCompare(a, b);
    });
  }, [data, side, sort]);

  const header = (
    <div className="flex items-start justify-between gap-2">
      <div>
        <h3 className="text-lg font-semibold">Pass direction and penetration</h3>
        <p className="text-xs text-muted-foreground">Sideways = within ±{tol}° of square · angles on a nominal {data?.pitchLengthMetres ?? 105}x{data?.pitchWidthMetres ?? 68} m pitch · lengths from Veo where supplied, else estimated</p>
      </div>
      <ChartExplainer title="Pass direction and penetration" explanation={explanation} className="-my-2 -mr-2" />
    </div>
  );

  if (!data || !data.available) {
    return (
      <section className="space-y-3 rounded-lg border bg-card p-4" data-testid="panel-pass-progression">
        {header}
        <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="empty-pass-progression">
          <p className="font-medium text-foreground">Pass direction is not available for this match.</p>
          <p className="mt-1">{data?.warning || "No located Veo pass events were received. Nothing is shown as zero."}</p>
        </div>
      </section>
    );
  }

  const toggle = (k: SortKey) => setSort((s) => ({ key: k, dir: s?.key === k ? (s.dir === "asc" ? "desc" : "asc") : k === "name" ? "asc" : "desc" }));
  const aria = (k: SortKey) => (sort?.key === k ? (sort.dir === "asc" ? "ascending" : "descending") : undefined);
  const icon = (k: SortKey) => {
    const I = sort?.key === k ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
    return <I aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />;
  };
  const un = data.unassigned;
  const sides: { id: Side; label: string; n: number }[] = [
    { id: "own", label: ownTeamName, n: data.players.filter((p) => p.side === "own").length },
    { id: "opponent", label: oppName, n: data.players.filter((p) => p.side === "opponent").length },
    { id: "unassigned", label: "Unassigned", n: data.players.filter((p) => p.side === "unassigned").length },
  ];

  return (
    <section className="min-w-0 space-y-4 rounded-lg border bg-card p-4" data-testid="panel-pass-progression">
      {header}
      {data.warning && (
        <div className="flex gap-2 rounded-md border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200" data-testid="text-pass-progression-warning">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{data.warning}</span>
        </div>
      )}
      <Comparison data={data} ownName={ownTeamName} oppName={oppName} homeAway={ha} compact={compact} />
      {un.attempted > 0 && (
        <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground" data-testid="text-unassigned-contribution">
          Unassigned team, kept separate: {un.attempted} attempted, {un.completed} completed
          {hasCompletedLocated(un) ? `, ${un.finalThirdEntries} final-third entries, ${un.completedForward} completed forward` : ", no located completed passes"}. Not counted for either side.
        </p>
      )}
      {compact ? (
        <p className="text-xs text-muted-foreground">Direction is not quality. Counts are observed Veo events only and may differ from Veo's summary.</p>
      ) : (
        <div className="space-y-2">
          <div role="tablist" aria-label="Player scope" className="flex flex-wrap gap-1.5">
            {sides.map((s) => (
              <button key={s.id} role="tab" type="button" aria-selected={side === s.id} onClick={() => setSide(s.id)} data-testid={`tab-pass-scope-${s.id}`}
                className={cn("min-h-9 rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  side === s.id ? "border-primary bg-primary text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:text-foreground")}>
                {s.label} <span className="ml-1 font-mono text-xs opacity-70">{s.n}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Ranked by final-third entries, then completed forward. Click a heading to sort; missing values stay last.</p>
          {rows.length === 0 ? (
            <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="empty-pass-players">No pass events attributed to players in this scope.</div>
          ) : (
            <div className="max-w-full overflow-x-auto rounded-md border">
              <table className="w-full text-sm" data-testid="table-pass-progression">
                <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th aria-sort={aria("name")} className="sticky left-0 z-10 bg-muted px-3 py-2 text-left font-semibold">
                      <button type="button" onClick={() => toggle("name")} data-testid="sort-pass-name" className="inline-flex min-h-9 items-center gap-1.5 uppercase tracking-wider hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">Player {icon("name")}</button>
                    </th>
                    {COLS.map((c) => (
                      <th key={c.key} aria-sort={aria(c.key)} title={c.title} className={cn("whitespace-nowrap px-2.5 py-2 text-right font-semibold", (c.key === "finalThirdEntries" || c.key === "completedForward") && "text-primary")}>
                        <button type="button" onClick={() => toggle(c.key)} data-testid={`sort-pass-${c.key}`} className="inline-flex min-h-9 items-center justify-end gap-1.5 uppercase tracking-wider hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{c.label} {icon(c.key)}</button>
                      </th>
                    ))}
                    <th scope="col" title="Located/attempted · completed located/completed (not sortable)" className="whitespace-nowrap px-2.5 py-2 text-right font-semibold">Coverage</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((p) => (
                    <tr key={p.key} className="bg-background" data-testid={`row-pass-${p.key}`}>
                      <td className="sticky left-0 z-10 whitespace-nowrap bg-background px-3 py-2 shadow-[1px_0_0_hsl(var(--border))]">
                        <span className="font-medium">{p.name}</span>
                        {p.jersey && <span className="ml-1.5 font-mono text-xs text-muted-foreground">#{p.jersey}</span>}
                      </td>
                      {COLS.map((c) => {
                        const v = val(p, c.key);
                        const txt = v == null ? "—" : (c.key.startsWith("average") || c.key === "progressiveAvgGain") ? fmtLen(v as number) : String(v);
                        const hi = (c.key === "finalThirdEntries" || c.key === "completedForward") && typeof v === "number" && v > 0;
                        return <td key={c.key} className={cn("px-2.5 py-1.5 text-right font-mono text-[13px] tabular-nums", hi && "font-bold text-primary", c.key === "finalThirdEntries" && "bg-primary/5")}>{txt}</td>;
                      })}
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono text-xs text-muted-foreground">{p.counts.located}/{p.counts.attempted} · {p.counts.completedLocated}/{p.counts.completed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <FinalThirdDetails passes={(data.finalThirdPasses ?? []).filter((x) => x.side === side)} scopeLabel={sides.find((x) => x.id === side)?.label ?? ""} />
          <p className="text-xs text-muted-foreground">A dash means not located, never zero. Coverage = located/attempted · completed located/completed. Roles and defenders are not inferred.</p>
        </div>
      )}
    </section>
  );
}

export default PassProgressionPanel;
