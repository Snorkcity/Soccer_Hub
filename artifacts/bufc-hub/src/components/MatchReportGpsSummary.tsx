// One-team physical output from the Catapult upload. Evidence-first: no
// opponent GPS, no home/away bars, no benchmarks. Missing = dash, never zero.
import { useState } from "react";
import type { MatchReportGps, MatchReportGpsMetric, MatchReportGpsPlayer } from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, ChevronDown, Info } from "lucide-react";

type Field = keyof MatchReportGpsPlayer;

const fmt = (v: number | null | undefined, dp: number) =>
  v == null || !Number.isFinite(v) ? "—" : v.toFixed(dp);

const isField = (f: string): f is Field =>
  ["distanceKm", "mPerMin", "sprintDistanceM", "veryHighSpeedM", "topSpeedKmh", "accelerations", "decelerations", "mins"].includes(f);

const playerValue = (p: MatchReportGpsPlayer, field: string): number | null => {
  if (!isField(field)) return null;
  const v = p[field];
  return typeof v === "number" ? v : null;
};

const legacyMetrics = (gps: MatchReportGps): (MatchReportGpsMetric & { pos: string | null })[] => {
  const count = (pos: string | null, f: Field) =>
    gps.players.filter(p => (pos == null || p.position === pos) && p[f] != null).length;
  return [
    { key: "legacy-distance", label: "Team distance", value: gps.totalDistanceKm, unit: "km", decimals: 1, playerField: "distanceKm", measuredPlayers: count(null, "distanceKm"), detail: "Sum of tracked players' distance.", pos: null },
    { key: "legacy-def", label: "Defenders", value: gps.defendersMPerMin, unit: "m/min", decimals: 0, playerField: "mPerMin", measuredPlayers: count("Defender", "mPerMin"), detail: "Average metres per minute, defenders.", pos: "Defender" },
    { key: "legacy-mid", label: "Midfielders", value: gps.midfieldersMPerMin, unit: "m/min", decimals: 0, playerField: "mPerMin", measuredPlayers: count("Midfielder", "mPerMin"), detail: "Average metres per minute, midfielders.", pos: "Midfielder" },
    { key: "legacy-fwd", label: "Forwards HSM", value: gps.forwardsHighSpeedM, unit: "m", decimals: 0, playerField: "sprintDistanceM", measuredPlayers: count("Forward", "sprintDistanceM"), detail: "High-speed metres (>18 km/h), forwards.", pos: "Forward" },
  ];
};

function PlayerBreakdown({ players, field, unit, dp }: { players: MatchReportGpsPlayer[]; field: string; unit: string; dp: number }) {
  const rows = players
    .map(p => ({ p, v: playerValue(p, field) }))
    .sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity));
  if (!rows.length) return <p className="text-xs text-muted-foreground">No player rows in this upload.</p>;
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-xs">
        <thead className="table-head">
          <tr><th className="text-left px-2 py-1.5">Player</th><th className="text-left px-2 py-1.5">Pos</th><th className="text-right px-2 py-1.5">Mins</th><th className="text-right px-2 py-1.5">{unit}</th></tr>
        </thead>
        <tbody>
          {rows.map(({ p, v }, i) => (
            <tr key={`${p.name}-${i}`} className="border-t" data-testid={`row-gps-player-${field}-${i}`}>
              <td className="px-2 py-1.5">{p.name}</td>
              <td className="px-2 py-1.5 text-muted-foreground">{p.position ?? "—"}</td>
              <td className="px-2 py-1.5 text-right font-mono">{p.mins != null ? Math.round(p.mins) : "—"}</td>
              <td className={`px-2 py-1.5 text-right font-mono ${v == null ? "text-muted-foreground" : ""}`}>{v == null ? "no data" : fmt(v, dp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MatchReportGpsSummary({ gps }: { gps: MatchReportGps }) {
  const highlights = gps.highlights && gps.highlights.length > 0 ? gps.highlights : null;
  const legacy = legacyMetrics(gps);
  const metrics = highlights ?? legacy;
  const [open, setOpen] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [showPositions, setShowPositions] = useState(false);
  const [openPos, setOpenPos] = useState<string | null>(null);
  const tracked = gps.playerCount;
  const active = metrics.find(m => m.key === open) ?? null;
  const activePos = (m: MatchReportGpsMetric) => (m as { pos?: string | null }).pos ?? null;

  return (
    <Card data-testid="card-gps-summary">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-500" />Physical output (GPS)
            </CardTitle>
            <CardDescription className="text-xs">
              Our Catapult upload for this round · <span data-testid="text-gps-tracked">{tracked} players tracked</span>. Opponent not tracked.
            </CardDescription>
          </div>
          <button
            type="button"
            onClick={() => setShowInfo(s => !s)}
            aria-expanded={showInfo}
            aria-label="How these GPS metrics are measured"
            className="h-8 w-8 shrink-0 grid place-items-center rounded-full border text-muted-foreground hover:text-foreground"
            data-testid="button-gps-info"
          >
            <Info className="h-4 w-4" />
          </button>
        </div>
        {showInfo && (
          <div className="mt-2 rounded-md border bg-muted/40 p-3 text-xs space-y-1" data-testid="text-gps-explainer">
            <p><b>Distance</b>: total km covered by tracked players.</p>
            <p><b>Distance per minute</b>: measured metres divided by those players’ playing minutes, weighted by minutes—not an average of player rates. Useful for reading midfield work rate alongside role and game demands. Player rates and midfielders’ position detail remain available below.</p>
            <p><b>HSM</b>: high-speed metres above 18 km/h (Catapult sprint distance).</p>
            <p><b>VHS</b>: very-high-speed metres above 25 km/h (zone 5 km x 1000).</p>
            <p><b>Top speed</b>: the single fastest km/h recorded — a maximum, not a sum.</p>
            <p><b>Accelerations and decelerations</b>: separate counts above 3 m/s² in magnitude. Both the 3–4 and &gt;4 bands must be recorded for each count.</p>
            <p className="text-muted-foreground pt-1">Higher output is not automatically better — it depends on role, minutes, game state and tactics. Players without a reading are shown as "no data", never zero. Partial totals cover measured players only. Role-based benchmarks are not set.</p>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {!highlights && (
          <p className="text-[11px] text-muted-foreground">Saved before key GPS highlights existed — showing the original snapshot values.</p>
        )}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {metrics.map(m => {
            const isOpen = open === m.key;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => setOpen(isOpen ? null : m.key)}
                aria-expanded={isOpen}
                className={`report-tile text-left rounded-md border p-3 min-h-[44px] transition-colors ${isOpen ? "ring-2 ring-primary" : ""}`}
                data-testid={`button-gps-metric-${m.key}`}
              >
                <div className="text-xs text-muted-foreground">{m.label}</div>
                <div className="report-value text-xl font-semibold mt-0.5">
                  {m.value == null ? <span className="text-muted-foreground">—</span> : fmt(m.value, m.decimals)}
                  <span className="text-xs font-normal text-muted-foreground ml-1">{m.value == null ? "no data" : m.unit}</span>
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {m.measuredPlayers} of {tracked} measured
                </div>
                <div className="text-[11px] text-primary mt-1 flex items-center gap-1">
                  Players <ChevronDown className={`h-3 w-3 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </div>
              </button>
            );
          })}
        </div>
        {active && (
          <div className="space-y-1.5" data-testid="panel-gps-breakdown">
            <p className="text-xs"><b>{active.label}</b> <span className="text-muted-foreground">· {active.detail}</span></p>
            <PlayerBreakdown
              players={gps.players.filter(p => activePos(active) == null || p.position === activePos(active))}
              field={active.playerField} unit={active.unit} dp={active.decimals}
            />
          </div>
        )}

        {highlights && (
          <div className="border-t pt-2">
            <button
              type="button"
              onClick={() => setShowPositions(s => !s)}
              aria-expanded={showPositions}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground min-h-[36px]"
              data-testid="button-gps-positions"
            >
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showPositions ? "rotate-180" : ""}`} />
              Position detail and season averages
            </button>
            {showPositions && (
              <div className="mt-2 space-y-2">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {legacy.map((m, i) => {
                    const avg = [gps.seasonAvgTotalDistanceKm, gps.seasonAvgDefendersMPerMin, gps.seasonAvgMidfieldersMPerMin, gps.seasonAvgForwardsHighSpeedM][i];
                    const isOpen = openPos === m.key;
                    return (
                      <button key={m.key} type="button" onClick={() => setOpenPos(isOpen ? null : m.key)} aria-expanded={isOpen}
                        className={`text-left rounded-md border p-2 ${isOpen ? "ring-2 ring-primary" : ""}`} data-testid={`button-gps-position-${m.key}`}>
                        <div className="text-[11px] text-muted-foreground">{m.label}</div>
                        <div className="text-sm font-semibold">{fmt(m.value, m.decimals)} <span className="text-[11px] font-normal text-muted-foreground">{m.unit}</span></div>
                        <div className="text-[11px] text-muted-foreground">season avg {avg != null ? `${fmt(avg, m.decimals)} ${m.unit}` : "—"}</div>
                      </button>
                    );
                  })}
                </div>
                {gps.gamesInAvg != null && <p className="text-[11px] text-muted-foreground">Season averages from {gps.gamesInAvg} other round{gps.gamesInAvg === 1 ? "" : "s"}.</p>}
                {openPos && (() => {
                  const m = legacy.find(x => x.key === openPos)!;
                  return <PlayerBreakdown players={gps.players.filter(p => m.pos == null || p.position === m.pos)} field={m.playerField} unit={m.unit} dp={m.decimals} />;
                })()}
              </div>
            )}
          </div>
        )}
        {!highlights && gps.gamesInAvg != null && (
          <p className="text-[11px] text-muted-foreground">
            Season avg: {legacy.map((m, i) => {
              const avg = [gps.seasonAvgTotalDistanceKm, gps.seasonAvgDefendersMPerMin, gps.seasonAvgMidfieldersMPerMin, gps.seasonAvgForwardsHighSpeedM][i];
              return `${m.label} ${avg != null ? `${fmt(avg, m.decimals)} ${m.unit}` : "—"}`;
            }).join(" · ")} ({gps.gamesInAvg} rounds)
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default MatchReportGpsSummary;
