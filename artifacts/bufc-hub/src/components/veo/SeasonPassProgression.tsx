import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, CalendarOff, ExternalLink, RotateCw, Search } from "lucide-react";
import {
  useGetVeoSeasonPassProgression,
  getGetVeoSeasonPassProgressionQueryKey,
  type VeoPassProgressionCounts,
  type VeoPassProgressionHistory,
  type VeoRecordingType,
  type VeoSeasonPassPlayer,
} from "@workspace/api-client-react";
import { ChartExplainer } from "@/components/ChartExplainer";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PROGRESSIVE_CAUTION, PROGRESSIVE_SHOWS, PROGRESSIVE_THRESHOLDS, progressiveAvgGain, progressiveValue } from "./passComparison";

type Props = { leagueId: number; year?: string; recordingType?: VeoRecordingType; mode: "team" | "player"; onOpenMatch?: (id: number) => void };
type Val = number | string | null;
type Col<T> = { key: string; label: string; title: string; get: (r: T) => Val; fmt?: (v: number) => string; hi?: boolean; align?: "left" };
type Sort = { key: string; dir: "asc" | "desc" } | null;

const fmtLen = (v: number) => `${v.toFixed(1)}`;
const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null);
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—");
const unknownCount = (c: VeoPassProgressionCounts) => Math.max(0, c.attempted - c.forward - c.sideways - c.backward);
const dir = (c: VeoPassProgressionCounts, n: number) => (c.located > 0 ? n : null);
const cmp = (c: VeoPassProgressionCounts, n: number) => (c.completedLocated > 0 ? n : null);

/** Column getters for anything carrying counts; history rows with available=false yield null everywhere. */
function countCols<T>(counts: (r: T) => VeoPassProgressionCounts | null): Col<T>[] {
  const g = (f: (c: VeoPassProgressionCounts) => number | null) => (r: T) => { const c = counts(r); return c ? f(c) : null; };
  return [
    { key: "finalThirdEntries", label: "F3 entries", title: "Completed passes from outside, received inside the final third", get: g((c) => cmp(c, c.finalThirdEntries)), hi: true },
    { key: "completedForward", label: "Cmp fwd", title: "Completed forward passes", get: g((c) => cmp(c, c.completedForward)), hi: true },
    { key: "progressive", label: "Prog", title: `Progressive completed: forward and gaining ${PROGRESSIVE_THRESHOLDS} (by starting third)`, get: g((c) => progressiveValue(c)), hi: true },
    { key: "progGain", label: "Prog gain m", title: "Average forward pitch-axis gain per progressive pass (m)", get: g((c) => progressiveAvgGain(c)), fmt: fmtLen },
    { key: "forward", label: "Fwd att", title: "Forward passes attempted (located)", get: g((c) => dir(c, c.forward)) },
    { key: "withinFinalThird", label: "Within F3", title: "Completed passes with both ends inside the final third", get: g((c) => cmp(c, c.withinFinalThird)) },
    { key: "sideways", label: "Side", title: "Sideways attempted, within ±22° of square", get: g((c) => dir(c, c.sideways)) },
    { key: "backward", label: "Back", title: "Backward attempted", get: g((c) => dir(c, c.backward)) },
    { key: "unknown", label: "Unknown", title: "Attempts without classifiable direction", get: g((c) => unknownCount(c)) },
    { key: "completed", label: "Cmp", title: "Completed passes", get: g((c) => c.completed) },
    { key: "attempted", label: "Att", title: "Attempted passes", get: g((c) => c.attempted) },
    { key: "avgLen", label: "Avg m", title: "Average pass length (m): Veo distance where supplied, else nominal-pitch estimate", get: g((c) => c.averageLengthMetres), fmt: fmtLen },
    { key: "avgEntry", label: "Avg entry m", title: "Average final-third entry length (m)", get: g((c) => c.averageEntryLengthMetres), fmt: fmtLen },
    { key: "coverage", label: "Located", title: "Share of attempts with usable coordinates (sorts by located %)", get: g((c) => (c.attempted > 0 ? c.located / c.attempted : null)), fmt: (v) => `${(v * 100).toFixed(0)}%` },
  ];
}

function sortRows<T>(rows: T[], cols: Col<T>[], sort: Sort, fallback: (a: T, b: T) => number) {
  if (!sort) return [...rows].sort(fallback);
  const col = cols.find((c) => c.key === sort.key);
  if (!col) return rows;
  return [...rows].sort((a, b) => {
    const va = col.get(a), vb = col.get(b);
    if (va == null && vb == null) return fallback(a, b);
    if (va == null) return 1;
    if (vb == null) return -1;
    const r = typeof va === "string" ? va.localeCompare(String(vb)) : (va as number) - (vb as number);
    return (sort.dir === "asc" ? r : -r) || fallback(a, b);
  });
}

function SortTable<T>({ rows, cols, rowKey, sort, setSort, lead, actions, onRow, selected, testid, coverage, fmtCell }: {
  fmtCell?: (key: string, r: T) => string | null | undefined;
  rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; sort: Sort; setSort: (s: Sort) => void; lead: Col<T>[];
  actions?: (r: T) => React.ReactNode; onRow?: (r: T) => void; selected?: string | null; testid: string; coverage: (r: T) => string;
}) {
  const all = [...lead, ...cols];
  const toggle = (c: Col<T>) => setSort({ key: c.key, dir: sort?.key === c.key ? (sort.dir === "asc" ? "desc" : "asc") : c.align === "left" ? "asc" : "desc" });
  return (
    <div className="max-w-full overflow-x-auto rounded-md border">
      <table className="w-full text-sm" data-testid={testid}>
        <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
          <tr>
            {all.map((c, i) => {
              const active = sort?.key === c.key;
              const I = active ? (sort!.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
              return (
                <th key={c.key} title={c.title} aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                  className={cn("whitespace-nowrap px-2.5 py-1 font-semibold", c.align === "left" ? "text-left" : "text-right", i === 0 && "sticky left-0 z-10 bg-muted px-3", c.hi && "text-primary")}>
                  <button type="button" onClick={() => toggle(c)} data-testid={`sort-${testid}-${c.key}`}
                    className="inline-flex min-h-9 items-center gap-1.5 uppercase tracking-wider hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                    {c.label} <I aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </th>
              );
            })}
            <th scope="col" title="located/attempted · completed located/completed" className="whitespace-nowrap px-2.5 py-2 text-right font-semibold">Coverage</th>
            {actions && <th scope="col" className="px-2.5 py-2"><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => {
            const k = rowKey(r);
            const sel = selected === k;
            return (
              <tr key={k} data-testid={`row-${testid}-${k}`} onClick={onRow ? () => onRow(r) : undefined}
                className={cn("bg-background", onRow && "cursor-pointer hover:bg-muted/30", sel && "bg-primary/10")}>
                {all.map((c, i) => {
                  const v = c.get(r);
                  const custom = fmtCell?.(c.key, r);
                  const txt = custom !== undefined ? (custom ?? "—") : v == null ? "—" : typeof v === "number" && c.fmt ? c.fmt(v) : String(v);
                  const strong = c.hi && typeof v === "number" && v > 0;
                  return (
                    <td key={c.key} className={cn(
                      i === 0 ? "sticky left-0 z-10 bg-background px-3 py-2 shadow-[1px_0_0_hsl(var(--border))]" : "px-2.5 py-1.5",
                      c.align === "left" ? "text-left" : "text-right font-mono text-[13px] tabular-nums",
                      "whitespace-nowrap", strong && "font-bold text-primary", c.key === "finalThirdEntries" && "bg-primary/5", v == null && "text-muted-foreground")}>
                      {i === 0 && onRow ? (
                        <button type="button" onClick={(e) => { e.stopPropagation(); onRow(r); }} data-testid={`select-${testid}-${k}`}
                          className="text-left font-medium underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{txt}</button>
                      ) : txt}
                    </td>
                  );
                })}
                <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono text-xs text-muted-foreground">{coverage(r)}</td>
                {actions && <td className="whitespace-nowrap px-2.5 py-1 text-right">{actions(r)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value, sub, strong, testid }: { label: string; value: string | number; sub?: string; strong?: boolean; testid: string }) {
  return (
    <div className={cn("rounded-md border px-3 py-2", strong ? "border-primary/50 bg-primary/10" : "bg-muted/40")} data-testid={testid}>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={cn("font-mono tabular-nums", strong ? "text-2xl font-bold text-primary" : "text-lg font-semibold")}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function Summary({ c, id, label }: { c: VeoPassProgressionCounts; id: string; label: string }) {
  const loc = c.located > 0, cl = c.completedLocated > 0;
  const d = (n: number) => (cl ? n : "—");
  return (
    <div className="space-y-2" data-testid={`season-summary-${id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold">{label}</h4>
        <span className="font-mono text-xs text-muted-foreground">located {c.located}/{c.attempted} att · {c.completedLocated}/{c.completed} cmp</span>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <Stat strong label="Final-third entries" value={d(c.finalThirdEntries)} sub={c.averageEntryLengthMetres != null ? `avg entry ${c.averageEntryLengthMetres.toFixed(1)} m` : "completed, outside to inside"} testid={`season-entries-${id}`} />
        <Stat strong label="Completed forward" value={d(c.completedForward)} sub={loc && cl && c.forward > 0 ? `of ${c.forward} forward att · ${pct(c.completedForward, c.forward)}` : "no completed forward located"} testid={`season-cmpfwd-${id}`} />
        <Stat strong label="Progressive completed" value={progressiveValue(c) ?? "—"} sub={progressiveValue(c) == null ? "not available" : progressiveAvgGain(c) != null ? `avg gain ${progressiveAvgGain(c)!.toFixed(1)} m · >20/15/10 m by third` : "avg gain — · >20/15/10 m by third"} testid={`season-progressive-${id}`} />
        <Stat label="Within final third" value={d(c.withinFinalThird)} sub="completed, both ends inside" testid={`season-within-${id}`} />
        <Stat label="Fwd / Side / Back" value={loc ? `${c.forward} / ${c.sideways} / ${c.backward}` : "—"} sub={`unknown ${unknownCount(c)}`} testid={`season-dirs-${id}`} />
        <Stat label="Completed / attempted" value={`${c.completed}/${c.attempted}`} sub={pct(c.completed, c.attempted)} testid={`season-completion-${id}`} />
        <Stat label="Avg pass m" value={c.averageLengthMetres != null ? c.averageLengthMetres.toFixed(1) : "—"} sub={c.providerDistanceCount + c.estimatedDistanceCount > 0 ? `${c.providerDistanceCount} Veo · ${c.estimatedDistanceCount} est.` : "no lengths"} testid={`season-len-${id}`} />
      </div>
    </div>
  );
}

const explanation = {
  shows: "Season history of pass direction and attacking-third penetration from located Veo pass events. Forward, sideways or backward uses the attacking direction for each period; sideways means within ±22° of directly square. Final-third entries are completed passes starting outside the attacking third and received inside it; within-final-third passes start and end inside it. The two never overlap. " + PROGRESSIVE_SHOWS + " Season totals sum observed events across recordings with the feed.",
  read: "Lead with final-third entries and completed forward passes, not raw volume. Season averages are weighted by passes, not an average of match averages. Coverage shows how many attempts and completions had usable coordinates. Players are own team only. A registered Hub player or a stable Veo player identity accumulates across matches; a name or shirt alone stays scoped to a single recording, because names and shirt numbers are not safe to join across games. Player histories include only recordings with pass events attributed to that identity; missing games do not mean the player did not play.",
  caution: "Direction is not quality: a forward pass is not proven to break a line and there is no score or per-90 here, because minutes are not part of this feed. A dash means not available or not located, never zero. Recordings without the pass feed show dashes. Failed passes often lack receiver coordinates, so direction can be unknown. Lengths come from Veo where supplied, otherwise estimated on a nominal 105 x 68 m pitch. Unassigned events are kept apart from both teams. " + PROGRESSIVE_CAUTION,
};

const histCounts = (m: VeoPassProgressionHistory) => (m.available ? m.counts : null);
const histCoverage = (m: VeoPassProgressionHistory) => (m.available ? `${m.counts.located}/${m.counts.attempted} · ${m.counts.completedLocated}/${m.counts.completed}` : "no feed");
const histLead: Col<VeoPassProgressionHistory>[] = [
  { key: "date", label: "Date", title: "Recording date", get: (m) => m.startsAt, align: "left" },
];
const histLead2: Col<VeoPassProgressionHistory>[] = [
  { key: "opponent", label: "Opponent", title: "Opponent or recording title", get: (m) => m.opponent || m.title, align: "left" },
];
const byDateDesc = (a: VeoPassProgressionHistory, b: VeoPassProgressionHistory) => (b.startsAt ?? "").localeCompare(a.startsAt ?? "");

function History({ matches, onOpenMatch, testid }: { matches: VeoPassProgressionHistory[]; onOpenMatch?: (id: number) => void; testid: string }) {
  const [sort, setSort] = useState<Sort>(null);
  const cols = useMemo(() => countCols(histCounts), []);
  const lead = useMemo(() => [...histLead, ...histLead2], []);
  const rows = useMemo(() => sortRows(matches, [...lead, ...cols], sort, byDateDesc), [matches, lead, cols, sort]);
  if (matches.length === 0) return <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid={`empty-${testid}`}>No recordings in this scope.</p>;
  return (
    <SortTable rows={rows} cols={cols} lead={lead} fmtCell={(k, m) => (k === "date" ? fmtDate(m.startsAt) : undefined)}
      rowKey={(m) => String(m.id)} sort={sort} setSort={setSort} testid={testid} coverage={histCoverage}
      actions={onOpenMatch ? (m) => (
        <button type="button" onClick={() => onOpenMatch(m.id)} data-testid={`button-open-match-${m.id}`}
          className="inline-flex min-h-9 items-center gap-1 rounded-md border px-2.5 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Open <ExternalLink aria-hidden="true" className="h-3 w-3" />
        </button>
      ) : undefined} />
  );
}

function Shell({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <section className="min-w-0 space-y-4 rounded-lg border bg-card p-4" data-testid="panel-season-pass-progression">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold">Season pass direction and penetration</h3>
          <p className="text-xs text-muted-foreground">{sub ?? "Sideways = within ±22° of square · weighted season averages · dash = not located, never zero"}</p>
        </div>
        <ChartExplainer title="Season pass direction and penetration" explanation={explanation} className="-my-2 -mr-2" />
      </div>
      {children}
    </section>
  );
}

function Skeleton() {
  return (
    <div className="space-y-3" data-testid="loading-season-pass-progression" aria-busy="true">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-md bg-muted/50" />)}</div>
      {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-9 animate-pulse rounded bg-muted/40" />)}
    </div>
  );
}

const playerLead: Col<VeoSeasonPassPlayer>[] = [
  { key: "name", label: "Player", title: "Player name", get: (p) => p.name, align: "left" },
  { key: "matchCount", label: "Matches", title: "Recordings with pass events for this player", get: (p) => p.matchCount },
];
const playerDefault = (a: VeoSeasonPassPlayer, b: VeoSeasonPassPlayer) => {
  const n = (p: VeoSeasonPassPlayer, k: "finalThirdEntries" | "completedForward") => (p.counts.completedLocated > 0 ? p.counts[k] : -1);
  return n(b, "finalThirdEntries") - n(a, "finalThirdEntries") || n(b, "completedForward") - n(a, "completedForward") || a.name.localeCompare(b.name);
};

function Players({ players, onOpenMatch }: { players: VeoSeasonPassPlayer[]; onOpenMatch?: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const [sel, setSel] = useState<string | null>(null);
  const cols = useMemo(() => countCols<VeoSeasonPassPlayer>((p) => p.counts), []);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? players.filter((p) => p.name.toLowerCase().includes(s)) : players;
    return sortRows(list, [...playerLead, ...cols], sort, playerDefault);
  }, [players, q, sort, cols]);
  const selected = players.find((p) => p.key === sel) ?? null;
  const unlinked = players.filter((p) => !p.linkedIdentity).length;

  if (selected) {
    return (
      <div className="space-y-4" data-testid="detail-season-pass-player">
        <button type="button" onClick={() => setSel(null)} data-testid="button-back-pass-players"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> All players
        </button>
        <Summary c={selected.counts} id="player" label={`${selected.name} · ${selected.matchCount} ${selected.matchCount === 1 ? "recording" : "recordings"}`} />
        {!selected.linkedIdentity && (
          <p className="rounded-md border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200" data-testid="text-unlinked-player">
            No reliable cross-match player identity, so this row covers one recording only. Link the Veo lineup name to your registered player in that match to accumulate a season history.
          </p>
        )}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Match by match</h4>
          <History matches={selected.matches} onOpenMatch={onOpenMatch} testid="table-pass-player-history" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search aria-hidden="true" className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search player" aria-label="Search player" className="pl-9 bg-background" data-testid="input-search-pass-players" />
        </div>
        <span className="text-xs text-muted-foreground" data-testid="text-pass-player-count">{rows.length} of {players.length} players · own team only</span>
      </div>
      {unlinked > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="text-unlinked-count">
          {unlinked} {unlinked === 1 ? "row has" : "rows have"} no reliable cross-match identity, kept to a single recording on purpose: names and shirts are not safe to join across games.
        </p>
      )}
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="empty-pass-players-search">No players match "{q}".</p>
      ) : (
        <SortTable rows={rows} cols={cols} lead={playerLead.map((c) => c.key === "name" ? { ...c, get: (p: VeoSeasonPassPlayer) => p.linkedIdentity ? p.name : `${p.name} (1 rec)` } : c)}
          rowKey={(p) => p.key} sort={sort} setSort={setSort} testid="table-season-pass-players" onRow={(p) => setSel(p.key)}
          coverage={(p) => `${p.counts.located}/${p.counts.attempted} · ${p.counts.completedLocated}/${p.counts.completed}`} />
      )}
      <p className="text-xs text-muted-foreground">Ranked by final-third entries, then completed forward. Tap a player for match-by-match progression. Missing values stay last in both sort directions.</p>
    </div>
  );
}

export function SeasonPassProgression({ leagueId, year, recordingType, mode, onOpenMatch }: Props) {
  const params = { leagueId, year: year ?? "", ...(recordingType ? { recordingType } : {}) };
  const { data, isLoading, isError, error, refetch, isFetching } = useGetVeoSeasonPassProgression(params, {
    query: { enabled: !!year && leagueId > 0, queryKey: getGetVeoSeasonPassProgressionQueryKey(params) },
  });

  if (!year) {
    return <Shell><div className="flex flex-col items-center gap-2 rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground" data-testid="empty-season-pass-no-year">
      <CalendarOff aria-hidden="true" className="h-6 w-6 opacity-50" /><p className="font-medium text-foreground">Choose a season</p><p>Pass progression history is tracked per campaign year.</p></div></Shell>;
  }
  if (isLoading) return <Shell><Skeleton /></Shell>;
  if (isError || !data) {
    return <Shell><div className="flex flex-col items-center gap-2 rounded-md border border-destructive/40 p-6 text-center text-sm" data-testid="error-season-pass-progression">
      <AlertTriangle aria-hidden="true" className="h-5 w-5 text-destructive" />
      <p className="font-medium">Season pass progression could not be loaded.</p>
      <p className="text-xs text-muted-foreground">{error instanceof Error ? error.message : "Please try again."}</p>
      <button type="button" onClick={() => refetch()} disabled={isFetching} data-testid="button-retry-season-pass"
        className="mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 hover:bg-muted disabled:opacity-50">
        <RotateCw aria-hidden="true" className={cn("h-4 w-4", isFetching && "animate-spin")} /> Retry
      </button></div></Shell>;
  }

  const sub = `${data.focusTeamName} · ${data.year} · pass feed in ${data.coverageCount} of ${data.totalCount} recordings`;
  if (data.coverageCount === 0) {
    return <Shell sub={sub}><div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="empty-season-pass-progression">
      <p className="font-medium text-foreground">No located pass events this season yet.</p><p className="mt-1">{data.totalCount > 0 ? "Recordings exist but none carry the Veo pass feed. Nothing is shown as zero." : "No recordings synced for this season and filter."}</p></div></Shell>;
  }

  const un = data.unassigned;
  return (
    <Shell sub={sub}>
      {data.coverageCount < data.totalCount && (
        <p className="flex gap-2 rounded-md border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200" data-testid="text-season-pass-coverage">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {data.totalCount - data.coverageCount} recording(s) have no pass feed; they show dashes and are excluded from totals.
        </p>
      )}
      {mode === "team" ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Summary c={data.own} id="own" label={data.focusTeamName} />
            <Summary c={data.opponent} id="opponent" label="Opponents combined" />
          </div>
          {un.attempted > 0 && (
            <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground" data-testid="text-season-unassigned">
              Unassigned, kept separate: {un.attempted} attempted, {un.completed} completed{un.completedLocated > 0 ? `, ${un.finalThirdEntries} final-third entries` : ""}. Not counted for either side.
            </p>
          )}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">{data.focusTeamName} match history</h4>
            <History matches={data.matches} onOpenMatch={onOpenMatch} testid="table-season-pass-matches" />
            <p className="text-xs text-muted-foreground">Newest first by default. Coverage = located/attempted · completed located/completed. Missing values stay last both ways.</p>
          </div>
        </>
      ) : data.players.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="empty-season-pass-players">No own-team pass events attributed to players this season.</p>
      ) : (
        <Players players={data.players} onOpenMatch={onOpenMatch} />
      )}
    </Shell>
  );
}

export default SeasonPassProgression;
