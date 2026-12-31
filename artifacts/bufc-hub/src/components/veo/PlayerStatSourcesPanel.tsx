import { useMemo, useState } from "react";
import {
  useGetPlayerStatSources,
  getGetPlayerStatSourcesQueryKey,
  useUpdatePlayerStatSources,
  type PlayerStatSources,
  type PlayerSourceChoice,
  type PlayerSourceMetricKey,
  type PlayerStatSourceUpdate,
  type PlayerStatSourceUpdateConfirmVeoItem,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertCircle, AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Check, Link2Off, Loader2, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { invalidateVeoQueries } from "./VeoRecordingTypeControl";
import { SourceBadge, SourceLegend, formatSourceValue } from "./SelectedPlayerStatsTable";
import { compareSelectedPlayerStats, type PlayerStatsSort, type PlayerStatsSortKey } from "@/lib/selectedPlayerStatsSorting";

const PHYSICAL: PlayerSourceMetricKey[] = ["distanceMetres", "topSpeedKmh", "avgSpeedKmh", "sprints", "hir", "sprintDistanceMetres", "playerLoad"];
const CHOICES: { v: PlayerSourceChoice; label: string }[] = [
  { v: "auto", label: "Auto" }, { v: "veo", label: "Veo" }, { v: "off", label: "Off" },
];
const NONE = "__none__";
const AUTO = "__auto__";

type Status = { kind: "saved" | "error" | "stale"; msg: string } | null;

export function PlayerStatSourcesPanel({ leagueId, veoId, year }: { leagueId: number; veoId: number; year?: string }) {
  const qc = useQueryClient();
  const params = { leagueId, veoId, ...(year ? { year } : {}) };
  const { data, isLoading, isError, error, refetch } = useGetPlayerStatSources(params, {
    query: { queryKey: getGetPlayerStatSourcesQueryKey(params), enabled: leagueId > 0 && veoId > 0 },
  });
  const mut = useUpdatePlayerStatSources();
  const [status, setStatus] = useState<Status>(null);
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [sort, setSort] = useState<PlayerStatsSort | null>(null);

  const metrics = data?.players[0]?.metrics ?? [];
  const selected = useMemo(
    () => data?.players.find((p) => p.rosterPlayerId === pickedId) ?? data?.players[0] ?? null,
    [data, pickedId],
  );
  const veoCounts = useMemo(() => {
    const one = (k: "goals" | "assists") => {
      const m = selected?.metrics.find((x) => x.key === k);
      return { total: m?.veoValue ?? null, confirmed: m?.officialValue == null && m?.veoValue != null && !m.needsReview,
        protected: m?.officialValue != null, selectedValue: m?.value ?? null };
    };
    return { goals: one("goals"), assists: one("assists") };
  }, [selected]);

  const save = async (patch: Partial<PlayerStatSourceUpdate>) => {
    if (!data || !data.canEdit) return;
    const serverYear = data.year ?? year;
    if (!serverYear) { setStatus({ kind: "error", msg: "Season year unknown — cannot save." }); return; }
    setStatus(null);
    try {
      const next: PlayerStatSources = await mut.mutateAsync({
        data: { leagueId, veoId, year: serverYear, revision: data.revision, ...patch },
      });
      qc.setQueryData(getGetPlayerStatSourcesQueryKey(params), next);
      await invalidateVeoQueries(qc);
      setStatus({ kind: "saved", msg: "Saved" });
    } catch (e) {
      const code = (e as { status?: number })?.status;
      if (code === 409) {
        setStatus({ kind: "stale", msg: "Someone else changed these sources. Latest values reloaded — check and re-apply your change." });
        void refetch();
      } else {
        setStatus({ kind: "error", msg: e instanceof Error && e.message ? e.message : "Could not save. Try again." });
      }
    }
  };

  if (isLoading) {
    return <Card><CardContent className="space-y-3 py-5"><div className="h-5 w-56 rounded bg-muted animate-pulse" /><div className="h-24 rounded bg-muted/60 animate-pulse" /></CardContent></Card>;
  }
  if (isError || !data) {
    return (
      <Card><CardContent className="flex flex-col items-center gap-2 py-8 text-center">
        <AlertCircle className="h-5 w-5 text-destructive" />
        <p className="font-medium text-destructive">Statistic sources could not be loaded.</p>
        <p className="text-xs text-muted-foreground">{error instanceof Error ? error.message : "No response from the server."}</p>
        <Button variant="outline" size="sm" onClick={() => refetch()} data-testid="button-retry-sources"><RefreshCw className="mr-1.5 h-4 w-4" />Retry</Button>
      </CardContent></Card>
    );
  }
  if (data.matchId == null) {
    return (
      <Card className="min-w-0 overflow-hidden" data-testid="panel-sources-unlinked"><CardContent className="flex items-start gap-3 py-5">
        <Link2Off className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div className="text-sm">
          <p className="font-semibold">Link this recording to a Hub match first</p>
          <p className="text-muted-foreground">Selected player statistics can only be chosen once the recording is linked to the official fixture. Raw Veo observations below remain viewable.</p>
        </div>
      </CardContent></Card>
    );
  }

  const ro = !data.canEdit;
  const sortedPlayers = sort ? [...data.players].sort((a, b) => compareSelectedPlayerStats(a, b, sort)) : data.players;
  const sortHeader = (key: PlayerStatsSortKey, label: string, className: string) => {
    const dir = sort?.key === key ? sort.direction : null;
    const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown;
    // Numbers start highest first; names start A to Z.
    const next = dir ? (dir === "asc" ? "desc" : "asc") : key === "playerName" ? "asc" : "desc";
    return (
      <th key={key} aria-sort={dir ? (dir === "asc" ? "ascending" : "descending") : undefined} className={className}>
        <button type="button" onClick={() => setSort({ key, direction: next })} data-testid={`sort-sources-${key}`}
          className="inline-flex min-h-9 items-center gap-1 text-[11px] leading-tight uppercase tracking-wide hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          {label}<Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        </button>
      </th>
    );
  };
  const busy = mut.isPending;
  const choiceFor = (k: PlayerSourceMetricKey) => selected?.metrics.find((m) => m.key === k)?.choice ?? "auto";
  const review = data.players.filter((p) => p.metrics.some((m) => m.needsReview)).length;

  return (
    <Card className="min-w-0 overflow-hidden border-primary/25" data-testid="panel-stat-sources" data-wide-content>
      <CardContent className="space-y-4 py-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold tracking-tight">Selected player statistics</h3>
            <p className="text-xs text-muted-foreground">What the Hub counts for this match. One source per stat — never averaged, never added twice. Our registered players only.</p>
          </div>
          <div className="flex items-center gap-2 text-xs" aria-live="polite">
            {ro && <span className="flex items-center gap-1 rounded border px-2 py-1 text-muted-foreground"><Lock className="h-3 w-3" />Read-only</span>}
            {busy && <span className="flex items-center gap-1 text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Saving</span>}
            {!busy && status?.kind === "saved" && <span className="flex items-center gap-1 text-emerald-400"><Check className="h-3 w-3" />Saved</span>}
          </div>
        </div>

        {status && status.kind !== "saved" && (
          <div className={`flex items-start gap-2 rounded-md border p-2.5 text-sm ${status.kind === "stale" ? "border-amber-400/40 bg-amber-500/10 text-amber-200" : "border-destructive/40 bg-destructive/10 text-destructive"}`} data-testid="status-sources-error">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{status.msg}
          </div>
        )}

        {/* Match-level settings */}
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex items-start justify-between gap-3 rounded-md border bg-muted/30 p-3">
            <span className="text-sm">
              <span className="font-medium">Fill gaps with Veo</span>
              <span className="block text-xs text-muted-foreground">Uses Veo only where no manual or GPS value exists.</span>
            </span>
            <Switch checked={data.enabled} disabled={ro || busy} onCheckedChange={(v) => save({ enabled: v })} data-testid="switch-veo-enabled" />
          </label>
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <div className="mb-1.5 font-medium">GPS session for this match</div>
            <Select value={data.gpsKey ?? NONE} disabled={ro || busy} onValueChange={(v) => save({ gpsKey: v === NONE ? null : v })}>
              <SelectTrigger className="w-full bg-background" data-testid="select-gps-group"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>None — no GPS linked</SelectItem>
                {data.gpsGroups.map((g) => <SelectItem key={g.key} value={g.key}>{g.label} · {g.playerCount} players</SelectItem>)}
              </SelectContent>
            </Select>
            {data.gpsGroups.length === 0 && <p className="mt-1 text-xs text-muted-foreground">No matching GPS uploads for this team and campaign.</p>}
          </div>
          {(["Goals", "Assists"] as const).map((lbl) => {
            const field = lbl === "Goals" ? "manualGoalsComplete" : "manualAssistsComplete";
            const automatic = lbl === "Goals" ? data.autoGoalsComplete : data.autoAssistsComplete;
            return (
              <label key={lbl} className="flex items-start justify-between gap-3 rounded-md border bg-muted/30 p-3">
                <span className="text-sm">
                  <span className="font-medium">Manual {lbl.toLowerCase()} complete</span>
                  <span className="block text-xs text-muted-foreground">{automatic
                    ? `Automatic: ${lbl === "Goals" ? "all goals match the saved score" : "every goal has an assister or confirmed No assist"}. Rechecked after goal or score changes.`
                    : "Players without an entry get a real 0, not a Veo value."}</span>
                </span>
                <Switch checked={data[field]} disabled={ro || busy || automatic} onCheckedChange={(v) => save({ [field]: v })} data-testid={`switch-manual-${lbl.toLowerCase()}`} />
              </label>
            );
          })}
        </div>

        {/* Player-scoped editing */}
        {selected && (
        <div className="space-y-3 rounded-md border border-primary/20 bg-primary/5 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Editing player</span>
            <Select value={String(selected.rosterPlayerId)} onValueChange={(v) => setPickedId(Number(v))}>
              <SelectTrigger className="w-64 max-w-full bg-background" data-testid="select-edit-player"><SelectValue /></SelectTrigger>
              <SelectContent>
                {data.players.map((p) => (
                  <SelectItem key={p.rosterPlayerId} value={String(p.rosterPlayerId)}>
                    {p.playerName}{p.shirtNumber != null ? ` #${p.shirtNumber}` : ""}{p.metrics.some((m) => m.needsReview) ? " · review" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">Choices and Veo review below apply to this player only.</span>
          </div>
        <div className="grid gap-3 md:grid-cols-2">
          {(["goals", "assists"] as PlayerStatSourceUpdateConfirmVeoItem[]).map((k) => {
            const c = veoCounts[k];
            return (
              <div key={k} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-violet-300/20 bg-violet-400/5 p-3">
                <div className="text-sm">
                  <div className="font-medium capitalize">Veo {k} for {selected.playerName}: <span className="font-mono tabular-nums">{c.total ?? "—"}</span></div>
                  <div className="text-xs text-muted-foreground">{c.protected ? `Manual/Dribl value ${c.selectedValue} is protected.`
                    : c.confirmed ? "Coach-confirmed for this player; counted when Veo is enabled for this stat." : "Not counted until you review the video and confirm."}</div>
                </div>
                {!ro && !c.confirmed && !c.protected && (
                  <Button size="sm" variant="outline" disabled={busy || c.total == null} onClick={() => save({ rosterPlayerId: selected.rosterPlayerId, confirmVeo: [k] })} data-testid={`button-confirm-veo-${k}`}>
                    <ShieldCheck className="mr-1.5 h-4 w-4" />I've reviewed — confirm
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        {!ro && (veoCounts.goals.confirmed || veoCounts.assists.confirmed) && (
          <Button size="sm" variant="ghost" className="text-xs" disabled={busy} onClick={() => save({ rosterPlayerId: selected.rosterPlayerId, clearConfirmations: true })} data-testid="button-clear-confirmations">Clear {selected.playerName}'s Veo confirmations</Button>
        )}

        {/* Per-stat choice */}
        {metrics.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Veo use per stat · {selected.playerName}</div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {metrics.map((m) => (
                <div key={m.key} className="flex items-center justify-between gap-2 rounded border bg-background/40 px-2.5 py-1.5">
                  <span className="truncate text-sm">{m.label}{PHYSICAL.includes(m.key) && <span className="ml-1 text-[10px] text-emerald-300">GPS first</span>}</span>
                  <div className="flex shrink-0 overflow-hidden rounded border" role="radiogroup" aria-label={`${m.label} source`}>
                    {CHOICES.map((c) => (
                      <button key={c.v} type="button" role="radio" aria-checked={choiceFor(m.key) === c.v} disabled={ro || busy}
                        onClick={() => choiceFor(m.key) !== c.v && save({ rosterPlayerId: selected.rosterPlayerId, choices: [{ key: m.key, choice: c.v }] })}
                        className={`px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed ${choiceFor(m.key) === c.v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                        data-testid={`choice-${m.key}-${c.v}`}>{c.label}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">Auto follows the match switch. Veo allows gap-filling for that stat. Off blocks Veo only — manual and GPS values are unaffected. GPS always wins for physical fields.</p>
          </div>
        )}
        </div>
        )}

        {/* Player table */}
        {data.players.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No registered players found for this match.</div>
        ) : (
          <div className="max-w-full overflow-x-auto rounded-md border">
            <table className="w-full text-sm" data-testid="table-stat-sources">
              <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  {sortHeader("playerName", "Player", "sticky left-0 z-10 bg-muted px-3 py-2 text-left")}
                  <th className="px-2 py-2 text-left">GPS name</th>
                  {metrics.map((m) => sortHeader(m.key, m.label, "px-2 py-2 text-right align-bottom"))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {sortedPlayers.map((p) => (
                  <tr key={p.rosterPlayerId} className="bg-background">
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-background px-3 py-2 shadow-[1px_0_0_hsl(var(--border))]">
                      <span className="font-medium">{p.playerName}</span>
                      {p.shirtNumber != null && <span className="ml-1.5 font-mono text-xs text-muted-foreground">#{p.shirtNumber}</span>}
                    </td>
                    <td className="px-2 py-1.5">
                      {ro || !data.gpsKey ? (
                        <span className="text-xs text-muted-foreground">{p.gpsName ?? "—"}</span>
                      ) : (
                        <Select value={p.gpsMappingMode === "auto" ? AUTO : p.gpsMappingMode === "none" ? NONE : p.gpsName && data.gpsNames.includes(p.gpsName) ? p.gpsName : undefined} disabled={busy}
                          onValueChange={(v) => save({ rosterPlayerId: p.rosterPlayerId, gpsName: v === NONE ? null : v === AUTO ? "" : v })}>
                          <SelectTrigger className="h-8 w-40 bg-background text-xs" data-testid={`select-gps-name-${p.rosterPlayerId}`}><SelectValue placeholder="No GPS match" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={AUTO}>Auto (match by name)</SelectItem>
                            <SelectItem value={NONE}>None (no GPS for player)</SelectItem>
                            {data.gpsNames.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      )}
                    </td>
                    {metrics.map((col) => {
                      const m = p.metrics.find((x) => x.key === col.key);
                      if (!m) return <td key={col.key} className="px-2 py-1.5 text-right text-muted-foreground">—</td>;
                      const alt = [m.officialValue != null && `Manual ${formatSourceValue(m, m.officialValue)}`, m.gpsValue != null && `GPS ${formatSourceValue(m, m.gpsValue)}`, m.veoValue != null && `Veo ${formatSourceValue(m, m.veoValue)}`].filter(Boolean).join(" · ");
                      return (
                        <td key={col.key} title={alt || "No source values"} className={`px-2 py-1.5 text-right align-top ${m.needsReview ? "bg-amber-500/10" : ""}`}>
                          <div className="font-mono tabular-nums text-[13px]">{formatSourceValue(m, m.value)}</div>
                          <div className="flex justify-end gap-1">
                            {m.source !== "missing" && <SourceBadge source={m.source} compact />}
                            {m.needsReview && <span className="rounded border border-amber-400/40 px-1 text-[10px] text-amber-300">REVIEW</span>}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <SourceLegend />
        <div className="space-y-0.5 text-xs text-muted-foreground">
          {review > 0 && <p className="text-amber-300">{review} player{review === 1 ? "" : "s"} have a REVIEW flag: sources disagree or a Veo value is awaiting coach confirmation.</p>}
          <p>Veo figures are camera estimates, not GPS. GPS recording duration is not minutes played. A dash means unknown; 0 is a recorded zero. Opponent and unresolved Veo players are never counted here.</p>
        </div>
      </CardContent>
    </Card>
  );
}

export default PlayerStatSourcesPanel;
