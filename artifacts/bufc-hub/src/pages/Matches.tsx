import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import {
  useListTeams,
  useListSeasons,
  useGetMatchResearch,
  getGetMatchResearchQueryKey,
} from "@workspace/api-client-react";
import type { MatchResearchGame, MatchResearchPlayer, OpponentProfileMatch } from "@workspace/api-client-react";
import { useLeagueModules } from "@/hooks/useLeagueModules";
import { useActiveLeague } from "@/contexts/LeagueContext";
import { NoAccess } from "@/components/NoAccess";
import MatchReportTab from "@/components/MatchReportTab";
import OpponentMatchReport from "@/components/OpponentMatchReport";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, RefreshCw, Info } from "lucide-react";
import { compareRecentResearchRows, DEFAULT_RECENT_SORT, type RecentResearchRow, type RecentSort, type RecentSortKey } from "@/lib/matchResearchSorting";

type MatchType = "competitive" | "friendly" | "training_game";
const TYPE_LABEL: Record<MatchType, string> = { competitive: "Competitive", friendly: "Friendly", training_game: "Training game" };
const ALL_TYPES: MatchType[] = ["competitive", "friendly", "training_game"];

const isPlayed = (m: MatchResearchGame) => m.scored != null && m.conceded != null && m.result != null;
const resultCls = (r: string | null) =>
  r === "W" ? "bg-green-500/15 text-green-700 border-green-500/30"
  : r === "L" ? "bg-red-500/15 text-red-700 border-red-500/30"
  : r === "D" ? "bg-amber-500/15 text-amber-700 border-amber-500/30"
  : "bg-muted text-muted-foreground border-border";
const fmtDate = (d: string | null) => {
  if (!d) return "Date TBC";
  const t = new Date(d);
  return isNaN(t.getTime()) ? d : t.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
};
const sortDesc = (a: MatchResearchGame, b: MatchResearchGame) => (b.matchDate ?? "").localeCompare(a.matchDate ?? "");

function Pill({ children, tone = "muted", title }: { children: React.ReactNode; tone?: "muted" | "primary" | "warn"; title?: string }) {
  return (
    <span title={title} className={cn(
      "inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap",
      tone === "primary" && "border-primary/30 bg-primary/10 text-primary",
      tone === "warn" && "border-amber-500/30 bg-amber-500/10 text-amber-700",
      tone === "muted" && "border-border bg-muted/50 text-muted-foreground",
    )}>{children}</span>
  );
}

export default function Matches() {
  const { data: teams, isLoading: teamsLoading } = useListTeams();
  const { data: seasons, isLoading: seasonsLoading } = useListSeasons();
  const { hasModule } = useLeagueModules();
  const { activeLeagueId, activeSeasonId } = useActiveLeague();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const qs = useMemo(() => new URLSearchParams(search), [search]);
  const urlClub = qs.get("club") ?? "";
  const urlMatchId = qs.get("matchId");
  const urlRowId = qs.get("matchRowId") ? Number(qs.get("matchRowId")) : null;

  const season = (seasons ?? []).find(s => s.id === activeSeasonId && s.leagueId === activeLeagueId) ?? null;
  const allowed = season != null && hasModule(season.leagueId, "season-stats", String(season.year));
  const team = (teams ?? []).find(t => t.analyticsEnabled && t.gender === "female") ?? teams?.[0];

  const [types, setTypes] = useState<Set<MatchType>>(new Set(ALL_TYPES));
  const [recentN, setRecentN] = useState<3 | 5>(3);
  const previousSeason = useRef<number | null>(null);
  useEffect(() => {
    if (activeSeasonId != null) {
      if (previousSeason.current != null && previousSeason.current !== activeSeasonId) {
        setLocation("/matches", { replace: true });
      }
      previousSeason.current = activeSeasonId;
    }
  }, [activeSeasonId, setLocation]);

  const params = { teamId: team?.id ?? 0, seasonId: season?.id ?? 0, ...(urlClub ? { club: urlClub } : {}) };
  const enabled = !!team && !!season && allowed;
  const research = useGetMatchResearch(params, { query: { enabled, queryKey: getGetMatchResearchQueryKey(params) } });
  // Never show a prior club's payload while a new club is loading.
  const data = research.data && (!urlClub || research.data.selectedClub === urlClub) ? research.data : undefined;

  const go = (next: { club?: string; matchId?: string | null; matchRowId?: number | null }) => {
    const p = new URLSearchParams();
    const club = next.club ?? urlClub;
    if (next.matchRowId != null) p.set("matchRowId", String(next.matchRowId));
    else {
      if (club) p.set("club", club);
      if (next.matchId) p.set("matchId", next.matchId);
    }
    const s = p.toString();
    setLocation(s ? `/matches?${s}` : "/matches");
  };

  const isFocus = !!data && data.selectedClub === data.focusClub;
  const filtered = useMemo(
    () => (data?.matches ?? []).filter(m => types.has(m.matchType as MatchType)).slice().sort(sortDesc),
    [data, types],
  );
  const selected = useMemo(() => {
    if (!data) return null;
    if (urlRowId != null) return filtered.find(m => m.ownMatchRowId === urlRowId) ?? null;
    if (urlMatchId) return filtered.find(m => m.matchId === urlMatchId) ?? null;
    return null;
  }, [data, filtered, urlRowId, urlMatchId]);
  const staleSelection = !!data && (urlRowId != null || !!urlMatchId) && !selected;
  useEffect(() => {
    document.querySelector('[data-testid="page-scroll"]')?.scrollTo({ top: 0, left: 0 });
  }, [selected?.matchId, data?.selectedClub]);

  if (teamsLoading || seasonsLoading || (!seasons && !activeSeasonId)) return <PageSkeleton />;
  if (!season) return <NoAccess title="No campaign selected" description="Choose a competition and year in the Viewing strip to browse its matches." />;
  if (!allowed) return <NoAccess title="Matches unavailable" description={`Season stats access is not enabled for ${season.label ?? season.year}.`} />;
  if (!team) return <NoAccess title="No analytics team" description="No analytics storage team is configured yet." />;

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Matches</h1>
          <p className="text-sm text-muted-foreground">Recorded results, squads and scorers for {season.label ?? season.year}. Only what was recorded is shown.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-muted-foreground" htmlFor="club-select">Club</label>
          <Select
            value={data?.selectedClub ?? urlClub ?? undefined}
            onValueChange={c => go({ club: c === data?.focusClub && !urlClub ? "" : c, matchId: null })}
            disabled={!data && !research.data}
          >
            <SelectTrigger id="club-select" className="w-[min(18rem,80vw)]" data-testid="select-club"><SelectValue placeholder="Loading clubs" /></SelectTrigger>
            <SelectContent>
              {(research.data?.clubs ?? []).map(c => (
                <SelectItem key={c} value={c}>{c}{c === research.data?.focusClub ? " (your club)" : ""}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {urlClub && data && urlClub !== data.focusClub && (
            <Button variant="ghost" size="sm" onClick={() => go({ club: "", matchId: null })} data-testid="button-back-to-own-club">Back to {data.focusClub}</Button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Match types">
        {ALL_TYPES.map(t => {
          const on = types.has(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              data-testid={`toggle-type-${t}`}
              onClick={() => setTypes(prev => { const n = new Set(prev); if (n.has(t)) { if (n.size > 1) n.delete(t); } else n.add(t); return n; })}
              className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors min-h-8",
                on ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-muted")}
            >{TYPE_LABEL[t]}</button>
          );
        })}
        {isFocus && <span className="text-xs text-muted-foreground flex items-center gap-1"><Info className="h-3.5 w-3.5" />Friendlies and training games never count toward competition points.</span>}
      </div>

      {research.isError ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-wrap items-center gap-3" data-testid="status-research-error">
          <AlertTriangle className="h-4 w-4 text-destructive" />
          <span className="text-sm">Could not load matches{urlClub ? ` for ${urlClub}` : ""}.</span>
          <Button size="sm" variant="outline" onClick={() => research.refetch()} data-testid="button-retry"><RefreshCw className="h-3.5 w-3.5 mr-1.5" />Retry</Button>
          {urlClub && <Button size="sm" variant="ghost" onClick={() => go({ club: "", matchId: null })}>Show my club</Button>}
        </div>
      ) : !data ? <PageSkeleton /> : (
        <>
          {staleSelection && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm flex flex-wrap items-center gap-2">
              That match is not in this club's list with the current type filters.
              <Button size="sm" variant="ghost" onClick={() => go({ matchId: null })}>Clear selection</Button>
            </div>
          )}
          <div className={cn("grid gap-5 min-w-0", !selected && "lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]")}>
            <div className={cn("min-w-0 max-h-[65svh] overflow-y-auto overscroll-contain", selected && "hidden")}>
            <MatchList
              matches={filtered}
              selected={selected}
              showType
              onOpen={m => m.ownMatchRowId != null && isFocus ? go({ matchRowId: m.ownMatchRowId }) : go({ club: urlClub || (isFocus ? "" : data.selectedClub), matchId: m.matchId })}
            />
            </div>
            <div className="min-w-0 space-y-5">
              {selected ? (
                <MatchDetail
                  key={`${season.id}|${data.selectedClub}|${selected.matchId}`}
                  game={selected}
                  club={data.selectedClub}
                  isFocus={isFocus}
                  supportsMinutes={data.supportsMinutes}
                  teamId={team.id}
                  seasonId={season.id}
                  allGames={data.matches}
                  onClose={() => go({ matchId: null })}
                />
              ) : (
                <RecentResearch
                  matches={filtered}
                  club={data.selectedClub}
                  supportsMinutes={data.supportsMinutes}
                  n={recentN}
                  setN={setRecentN}
                />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-4" data-testid="status-loading">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
        <Skeleton className="h-72" />
      </div>
    </div>
  );
}

function MatchList({ matches, selected, showType, onOpen }: {
  matches: MatchResearchGame[]; selected: MatchResearchGame | null; showType: boolean; onOpen: (m: MatchResearchGame) => void;
}) {
  if (matches.length === 0) {
    return <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground" data-testid="list-matches">No matches recorded for the selected types this campaign.</div>;
  }
  return (
    <ul className="space-y-1.5 min-w-0" data-testid="list-matches" aria-label="Match list">
      {matches.map(m => {
        const active = selected?.matchId === m.matchId;
        return (
          <li key={m.matchId}>
            <button
              type="button"
              onClick={() => onOpen(m)}
              aria-current={active ? "true" : undefined}
              data-testid={`button-open-match-${m.matchId}`}
              className={cn("w-full text-left rounded-lg border px-3 py-2.5 transition-colors flex items-center gap-3 min-w-0",
                active ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60")}
            >
              <span className={cn("shrink-0 w-12 text-center rounded border px-1 py-1 text-xs font-semibold tabular-nums", resultCls(m.result))}>
                {isPlayed(m) ? `${m.scored}–${m.conceded}` : "TBC"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{m.homeAway === "A" ? "at " : m.homeAway === "H" ? "v " : ""}{m.opponent}</span>
                <span className="flex flex-wrap items-center gap-1 mt-1 text-xs text-muted-foreground">
                  <span>{fmtDate(m.matchDate)}</span>
                  {m.homeAway && <Pill>{m.homeAway === "H" ? "Home" : "Away"}</Pill>}
                  {showType && m.matchType !== "competitive" && <Pill tone="warn">{TYPE_LABEL[m.matchType as MatchType]}</Pill>}
                  {m.hasVeo && <Pill tone="primary" title="Veo recording linked">Veo</Pill>}
                  {m.hasGps && <Pill tone="primary" title="GPS data linked">GPS</Pill>}
                  {m.squadRecorded && <Pill title="Team sheet recorded">Squad</Pill>}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="sr-only">Open report</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function MatchDetail({ game, club, isFocus, supportsMinutes, teamId, seasonId, allGames, onClose }: {
  game: MatchResearchGame; club: string; isFocus: boolean; supportsMinutes: boolean;
  teamId: number; seasonId: number; allGames: MatchResearchGame[]; onClose: () => void;
}) {
  const played = isPlayed(game);
  const opponentMatches = useMemo<OpponentProfileMatch[]>(
    () => allGames.filter(isPlayed).map(m => ({
      matchId: m.matchId, matchDate: m.matchDate, opponent: m.opponent, homeAway: m.homeAway ?? "",
      scored: m.scored as number, conceded: m.conceded as number, result: m.result as string,
    })),
    [allGames],
  );
  return (
    <section className="report-scope space-y-5 min-w-0 rounded-xl bg-[hsl(var(--background))] p-3 sm:p-4" data-testid="section-match-detail">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{club} · {fmtDate(game.matchDate)} · {TYPE_LABEL[game.matchType as MatchType]}</p>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight break-words">{game.homeAway === "A" ? "at " : "v "}{game.opponent}{played ? ` · ${game.result} ${game.scored}–${game.conceded}` : ""}</h2>
        </div>
        <Button variant="outline" size="sm" onClick={onClose} data-testid="button-close-match">Back to matches</Button>
      </div>

      <div className="space-y-2" data-testid="section-match-report">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Match report</h3>
        {!played ? (
          <>
            <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No result recorded yet, so there is no report for this game.</div>
            <SquadPanel game={game} supportsMinutes={supportsMinutes} />
          </>
        ) : isFocus && game.ownMatchRowId != null ? (
          <MatchReportTab key={`${seasonId}|${club}|${game.matchId}`} teamId={teamId} seasonId={seasonId} selectedMatchRowId={game.ownMatchRowId} hideMatchPicker beforePlayerStatistics={<SquadPanel game={game} supportsMinutes={supportsMinutes} />} />
        ) : (
          <>
            {isFocus && (
              <div className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
                This is league evidence only. It is not linked to a Hub match record, so private GPS and Veo sources are not available for it.
              </div>
            )}
            <OpponentMatchReport key={`${seasonId}|${club}|${game.matchId}`} teamId={teamId} seasonId={seasonId} club={club} matches={opponentMatches} selectedMatchId={game.matchId} hideMatchPicker />
            <SquadPanel game={game} supportsMinutes={supportsMinutes} />
          </>
        )}
      </div>
    </section>
  );
}

function SquadPanel({ game, supportsMinutes }: { game: MatchResearchGame; supportsMinutes: boolean }) {
  const lineup = game.players.filter(p => p.rosterRecorded);
  const evidenceOnly = game.players.filter(p => !p.rosterRecorded);
  const starters = lineup.filter(p => p.started === true);
  const bench = lineup.filter(p => p.started === false && p.appearance === true);
  const unused = lineup.filter(p => p.appearance === false && p.started !== true);
  const unknown = lineup.filter(p => !starters.includes(p) && !bench.includes(p) && !unused.includes(p));
  const groups: [string, MatchResearchPlayer[]][] = supportsMinutes
    ? [["Started", starters], ["Came on", bench], ["Unused (named, did not play)", unused], ["Role not recorded", unknown]]
    : [["Appeared", lineup.filter(p => p.appearance === true)], ["Named, recorded as not appearing", unused], ["Appearance not recorded", lineup.filter(p => p.appearance == null)]];

  return (
    <div className="space-y-3 min-w-0" data-testid="section-squad">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Recorded squad</h3>
        {!game.goalsComplete && <Pill tone="warn">Goal scorers incomplete</Pill>}
        {!game.assistsComplete && <Pill tone="warn">Assists incomplete</Pill>}
        {!supportsMinutes && <Pill title="Rolling substitutions: starts and minutes are not tracked">Rolling subs</Pill>}
      </div>
      {!game.squadRecorded || lineup.length === 0 ? (
        <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No team sheet recorded for this game.</div>
      ) : (
        groups.filter(([, ps]) => ps.length > 0).map(([label, ps]) => (
          <div key={label} className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground mb-1">{label} · {ps.length}</p>
            <PlayerTable players={ps} supportsMinutes={supportsMinutes} />
          </div>
        ))
      )}
      {evidenceOnly.length > 0 && (
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground mb-1">Goal or assist evidence only (not on a recorded team sheet)</p>
          <PlayerTable players={evidenceOnly} supportsMinutes={false} contributionsOnly />
        </div>
      )}
    </div>
  );
}

const dash = (v: number | null) => (v == null ? "–" : v);

function PlayerTable({ players, supportsMinutes, contributionsOnly = false }: { players: MatchResearchPlayer[]; supportsMinutes: boolean; contributionsOnly?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th className="px-2 py-1.5 text-left w-10">#</th>
            <th className="px-2 py-1.5 text-left">Player</th>
            {!contributionsOnly && <th className="px-2 py-1.5 text-left">Pos</th>}
            {supportsMinutes && !contributionsOnly && <th className="px-2 py-1.5 text-right">Min</th>}
            <th className="px-2 py-1.5 text-right">G</th>
            <th className="px-2 py-1.5 text-right">A</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p, i) => (
            <tr key={`${p.name}-${i}`} className="border-t">
              <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{p.shirtNumber ?? "–"}</td>
              <td className="px-2 py-1.5">{p.name}{p.borrowed && <span className="ml-1.5"><Pill>Borrowed</Pill></span>}</td>
              {!contributionsOnly && <td className="px-2 py-1.5 text-muted-foreground">{p.position ?? "–"}</td>}
              {supportsMinutes && !contributionsOnly && <td className="px-2 py-1.5 text-right tabular-nums">{dash(p.minutesPlayed)}</td>}
              <td className="px-2 py-1.5 text-right tabular-nums">{dash(p.goals)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{dash(p.assists)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecentResearch({ matches, club, supportsMinutes, n, setN }: {
  matches: MatchResearchGame[]; club: string; supportsMinutes: boolean; n: 3 | 5; setN: (n: 3 | 5) => void;
}) {
  const recent = useMemo(() => matches.filter(isPlayed).slice(0, n), [matches, n]);
  const [sort, setSort] = useState<RecentSort>(DEFAULT_RECENT_SORT);
  const activeSort = (sort.key.startsWith("game:") && !recent.some(g => `game:${g.matchId}` === sort.key))
    || (!supportsMinutes && (sort.key === "starts" || sort.key === "minutes")) ? DEFAULT_RECENT_SORT : sort;
  const rows = useMemo(() => {
    const map = new Map<string, RecentResearchRow>();
    for (const g of recent) for (const p of g.players) {
      const r = map.get(p.name) ?? { name: p.name, shirts: new Set<string>(), named: 0, apps: 0, starts: 0, minutes: 0, goals: 0, assists: 0, appKnown: 0, startKnown: 0, minutesKnown: 0, goalsKnown: 0, assistsKnown: 0, borrowed: false, per: {} };
      if (p.shirtNumber) r.shirts.add(p.shirtNumber);
      if (p.rosterRecorded) r.named++;
      if (p.appearance === true) r.apps++;
      if (p.started === true) r.starts++;
      if (p.appearance != null) r.appKnown++;
      if (p.started != null) r.startKnown++;
      if (p.minutesPlayed != null) {
        r.minutesKnown++;
        r.minutes += p.minutesPlayed;
      }
      if (p.goals != null) r.goalsKnown++;
      if (p.assists != null) r.assistsKnown++;
      r.goals += p.goals ?? 0;
      r.assists += p.assists ?? 0;
      r.borrowed ||= p.borrowed;
      r.per[g.matchId] = p;
      map.set(p.name, r);
    }
    return [...map.values()].sort((a, b) => b.goals - a.goals || b.apps - a.apps || a.name.localeCompare(b.name));
  }, [recent]);
  const sortedRows = useMemo(
    () => [...rows].sort((a, b) => compareRecentResearchRows(a, b, activeSort, supportsMinutes)),
    [rows, activeSort.key, activeSort.direction, supportsMinutes],
  );
  const goalGaps = recent.filter(g => !g.goalsComplete).length;
  const scorers = rows.filter(r => r.goals > 0);
  const total = (value: number, known: number) => known === 0 ? "–" : known < recent.length ? `≥${value}` : value;
  const gameSortHelp = supportsMinutes
    ? "Sort by recorded minutes, then appearances, goals and assists. Unknown values stay last."
    : "Sort by recorded appearances, goals and assists. Unknown values stay last.";
  const heading = (key: RecentSortKey, label: string, options: {
    title?: string; align?: "left" | "right"; children?: React.ReactNode; testId?: string;
  } = {}) => {
    const active = activeSort.key === key;
    const Icon = !active ? ArrowUpDown : activeSort.direction === "asc" ? ArrowUp : ArrowDown;
    return (
      <th key={key} scope="col" className={cn("px-2 py-1.5 whitespace-nowrap", options.align === "left" ? "text-left" : "text-right")}
        aria-sort={active ? activeSort.direction === "asc" ? "ascending" : "descending" : "none"} data-testid={options.testId}>
        <button type="button" aria-label={`Sort by ${label}`} title={options.title}
          data-testid={`sort-recent-${key}`}
          onClick={() => setSort({ key, direction: active ? activeSort.direction === "asc" ? "desc" : "asc" : key === "name" ? "asc" : "desc" })}
          className={cn("flex min-h-8 w-full items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", options.align === "left" ? "justify-start" : "justify-end")}>
          {options.children ?? label}
          <Icon aria-hidden="true" className={cn("h-3 w-3 shrink-0", !active && "opacity-40")} />
        </button>
      </th>
    );
  };

  const cell = (p: MatchResearchPlayer | undefined) => {
    if (!p) return <span className="text-muted-foreground/50">·</span>;
    if (!p.rosterRecorded) return <span className="text-xs">{p.goals ? `${p.goals}G` : ""}{p.assists ? ` ${p.assists}A` : ""}</span>;
    const role = p.appearance === false ? "Unused" : supportsMinutes && p.started === true ? "Start" : supportsMinutes && p.started === false && p.appearance ? "Sub" : p.appearance ? "App" : "Named";
    return <span className="text-xs">{role}{supportsMinutes && p.minutesPlayed != null ? ` · ${p.minutesPlayed}′` : ""}{p.goals ? ` ${p.goals}G` : ""}{p.assists ? ` ${p.assists}A` : ""}</span>;
  };

  return (
    <section className="space-y-4 min-w-0" data-testid="section-recent-research">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Recent form · {club}</h2>
          <p className="text-xs text-muted-foreground">Last {recent.length} played match{recent.length === 1 ? "" : "es"} in the list. Select a match for its full squad and report.</p>
        </div>
        <div className="flex rounded-md border overflow-hidden" role="group" aria-label="Number of recent matches">
          {([3, 5] as const).map(v => (
            <button key={v} type="button" aria-pressed={n === v} onClick={() => setN(v)} data-testid={`toggle-recent-${v}`}
              className={cn("px-3 py-1 text-xs font-medium min-h-8", n === v ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>Last {v}</button>
          ))}
        </div>
      </div>

      {recent.length === 0 ? (
        <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">No played matches with a recorded result yet.</div>
      ) : (
        <>
          <div className="rounded-lg border p-3 space-y-2" data-testid="section-recent-scorers">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">Recorded goals</h3>
              {goalGaps > 0 && <Pill tone="warn">Scorers incomplete in {goalGaps} of {recent.length} games</Pill>}
            </div>
            {scorers.length === 0 ? (
              <p className="text-sm text-muted-foreground">No goal scorers recorded in these games.</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {scorers.map(r => (
                  <li key={r.name} className="rounded-md bg-muted/50 px-2.5 py-1 text-sm">
                    <span className="font-medium">{r.name}</span> <span className="tabular-nums text-muted-foreground">{r.goals}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="overflow-x-auto rounded-md border" data-testid="section-recent-squad">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  {heading("name", "Player", { align: "left" })}
                  {heading("named", "Named", { title: "Recorded on a team sheet" })}
                  {heading("apps", "Apps", { title: "Recorded appearances" })}
                  {supportsMinutes && heading("starts", "Starts", { title: "Recorded starts" })}
                  {supportsMinutes && heading("minutes", "Minutes", { title: "Recorded minutes across the selected recent matches", testId: "heading-recent-minutes" })}
                  {heading("goals", "G", { title: "Recorded goals" })}
                  {heading("assists", "A", { title: "Recorded assists" })}
                  {recent.map(g => (
                    heading(`game:${g.matchId}`, `${fmtDate(g.matchDate)} v ${g.opponent}`, {
                      align: "left", title: gameSortHelp,
                      children: <span>{fmtDate(g.matchDate)}<span className="block font-normal truncate max-w-[6rem]">{g.opponent}</span></span>,
                    })
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedRows.map(r => (
                  <tr key={r.name} className="border-t">
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {r.shirts.size > 0 && <span className="text-muted-foreground tabular-nums mr-1.5">{[...r.shirts].join("/")}</span>}
                      {r.name}{r.borrowed && <span className="ml-1.5"><Pill>Borrowed</Pill></span>}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.named || "–"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{total(r.apps, r.appKnown)}</td>
                    {supportsMinutes && <td className="px-2 py-1.5 text-right tabular-nums">{total(r.starts, r.startKnown)}</td>}
                    {supportsMinutes && <td className="px-2 py-1.5 text-right tabular-nums" data-testid="cell-recent-minutes">{total(r.minutes, r.minutesKnown)}</td>}
                    <td className="px-2 py-1.5 text-right tabular-nums">{total(r.goals, r.goalsKnown)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{total(r.assists, r.assistsKnown)}</td>
                    {recent.map(g => <td key={g.matchId} className="px-2 py-1.5 whitespace-nowrap">{cell(r.per[g.matchId])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Click any column heading to sort; click again to reverse. Game columns: {gameSortHelp} Counts include only what was recorded. A dash means unknown, not zero; ≥ marks a lower bound where some games lack evidence. Named counts are recorded team-sheet entries. Goal/assist evidence alone does not establish a team-sheet place. This is past usage, not a predicted lineup.</p>
        </>
      )}
    </section>
  );
}
