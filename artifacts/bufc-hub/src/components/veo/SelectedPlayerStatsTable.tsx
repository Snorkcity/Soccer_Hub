import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { PlayerSourceMetric, PlayerSourceMetricSource, SelectedPlayerStatistics } from "@workspace/api-client-react";
import { compareSelectedPlayerStats, type PlayerStatsSort, type PlayerStatsSortKey } from "@/lib/selectedPlayerStatsSorting";

export const SOURCE_META: Record<PlayerSourceMetricSource, { label: string; short: string; cls: string; help: string }> = {
  official: { label: "Manual / Dribl", short: "MAN", cls: "bg-sky-400/15 text-sky-200 border-sky-300/30", help: "Entered by staff or synced from Dribl. Always protected." },
  gps: { label: "GPS", short: "GPS", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30", help: "Wearable GPS from the linked session. Authoritative for physical fields." },
  veo: { label: "Veo estimate", short: "VEO", cls: "bg-amber-500/15 text-amber-300 border-amber-400/30", help: "Camera estimate used only to fill a gap. Not GPS." },
  veo_confirmed: { label: "Veo, coach-confirmed", short: "VEO+", cls: "bg-violet-400/15 text-violet-200 border-violet-300/30", help: "Veo count the coach explicitly reviewed and confirmed." },
  missing: { label: "No data", short: "—", cls: "bg-muted text-muted-foreground border-border", help: "No source has a value. Shown as a dash, never as 0." },
};

export function formatSourceValue(m: Pick<PlayerSourceMetric, "key" | "unit">, v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  if (m.key === "distanceMetres" || m.key === "sprintDistanceMetres" || m.key === "hir") return Math.round(v).toLocaleString("en-AU");
  if (m.key === "passSuccess") return v.toFixed(1);
  if (m.key === "topSpeedKmh" || m.key === "avgSpeedKmh" || m.key === "playerLoad") return v.toFixed(1);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function SourceBadge({ source, compact }: { source: PlayerSourceMetricSource; compact?: boolean }) {
  const meta = SOURCE_META[source];
  return (
    <span title={meta.help} className={`inline-flex items-center rounded border px-1 py-px font-mono text-[10px] leading-tight tracking-wide ${meta.cls}`}>
      {compact ? meta.short : meta.label}
    </span>
  );
}

export function SourceLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground" data-testid="legend-stat-sources">
      {(Object.keys(SOURCE_META) as PlayerSourceMetricSource[]).map((s) => (
        <span key={s} className="flex items-center gap-1.5"><SourceBadge source={s} compact /> {SOURCE_META[s].label}</span>
      ))}
    </div>
  );
}

/** Read-only view of the selected (not raw) per-player values with their source. */
export function SelectedPlayerStatsTable({ players }: { players: SelectedPlayerStatistics[] }) {
  const [sort, setSort] = useState<PlayerStatsSort | null>(null);
  if (!players.length) {
    return <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="empty-selected-stats">No selected player statistics for this match yet.</div>;
  }
  const columns = players[0].metrics.map((m) => ({ key: m.key, label: m.label, unit: m.unit }));
  const activeSort = sort && (sort.key === "playerName" || columns.some((c) => c.key === sort.key)) ? sort : null;
  const sortedPlayers = activeSort ? [...players].sort((a, b) => compareSelectedPlayerStats(a, b, activeSort)) : players;
  const toggleSort = (key: PlayerStatsSortKey) => setSort({
    key,
    direction: activeSort?.key === key ? (activeSort.direction === "asc" ? "desc" : "asc") : key === "playerName" ? "asc" : "desc",
  });
  const sortOrder = (key: PlayerStatsSortKey): "ascending" | "descending" | undefined =>
    activeSort?.key === key ? activeSort.direction === "asc" ? "ascending" : "descending" : undefined;
  const sortIcon = (key: PlayerStatsSortKey) => {
    const Icon = activeSort?.key === key ? activeSort.direction === "asc" ? ArrowUp : ArrowDown : ArrowUpDown;
    return <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />;
  };
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Click a column heading to sort; click again to reverse. Missing values stay last.</p>
      <div className="max-w-full overflow-x-auto rounded-md border bg-card">
        <table className="w-full text-sm" data-testid="table-selected-player-stats">
          <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th aria-sort={sortOrder("playerName")} className="sticky left-0 z-10 bg-muted px-3 py-2 text-left font-semibold">
                <button type="button" onClick={() => toggleSort("playerName")} data-testid="sort-player-stats-playerName" className="inline-flex min-h-9 items-center gap-1.5 text-left uppercase tracking-wider hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  Player {sortIcon("playerName")}
                </button>
              </th>
              {columns.map((c) => (
                <th key={c.key} aria-sort={sortOrder(c.key)} className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort(c.key)} data-testid={`sort-player-stats-${c.key}`} className="inline-flex min-h-9 items-center justify-end gap-1.5 text-right uppercase tracking-wider hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                    <span>{c.label}{c.unit ? <span className="ml-1 normal-case opacity-60">{c.unit}</span> : null}</span>
                    {sortIcon(c.key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {sortedPlayers.map((p) => (
              <tr key={p.rosterPlayerId} className="bg-background" data-testid={`row-selected-${p.rosterPlayerId}`}>
                <td className="sticky left-0 z-10 bg-background px-3 py-2 whitespace-nowrap shadow-[1px_0_0_hsl(var(--border))]">
                  <span className="font-medium">{p.playerName}</span>
                  {p.shirtNumber != null && <span className="ml-1.5 font-mono text-xs text-muted-foreground">#{p.shirtNumber}</span>}
                </td>
                {columns.map((c) => {
                  const m = p.metrics.find((x) => x.key === c.key);
                  return (
                    <td key={c.key} className="px-2.5 py-1.5 text-right align-top">
                      <div className="font-mono tabular-nums text-[13px]">{m ? formatSourceValue(m, m.value) : "—"}</div>
                      {m && m.source !== "missing" && <SourceBadge source={m.source} compact />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SourceLegend />
      <p className="text-xs text-muted-foreground">Selected values only — one source per stat, never averaged. Veo values are camera estimates, not GPS. GPS recording time is not minutes played. A dash means unknown; 0 is a real zero.</p>
    </div>
  );
}

export default SelectedPlayerStatsTable;
