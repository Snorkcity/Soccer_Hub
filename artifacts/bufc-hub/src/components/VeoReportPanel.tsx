// Veo match intelligence inside the Football Match Report — shown only when
// this Hub match has a linked Veo recording (see Match links on Veo Insights).
// SIEM-style layering, in coach language: correlated key findings first, then
// a unified moment timeline, then the drill-down charts (momentum, field tilt,
// match shape). Findings + all series are computed server-side and frozen
// into saved reports via the optional `preloaded` prop.
import { useGetVeoReportStats, getGetVeoReportStatsQueryKey, type VeoReportStats } from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Video, TrendingUp, AlertTriangle, Info } from "lucide-react";
import { ChartExplainer } from "@/components/ChartExplainer";
import { PassProgressionPanel } from "@/components/veo/PassProgressionPanel";
import { MatchReportOverview } from "@/components/veo/MatchReportOverview";
import { PressureScaleControl, usePressureScale } from "@/components/veo/PressureScaleControl";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
  LineChart, Line,
} from "recharts";
import { useActiveLeague } from "@/contexts/LeagueContext";
import {
  clampMatchMinute,
  matchTimelineTicks,
  matchTimingForLeague,
  veoPeriodBreaks,
  formatVeoDuration,
  formatVeoTimelineTick,
} from "@workspace/api-zod";

const C_US = "hsl(var(--team-us, var(--chart-1)))";
const C_THEM = "hsl(var(--team-them, var(--chart-5)))";
const AXIS = { stroke: "hsl(var(--muted-foreground))", fontSize: 11 };
const TOOLTIP_BOX: React.CSSProperties = {
  backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))",
  color: "hsl(var(--foreground))", fontSize: 12, borderRadius: 8, padding: "8px 12px",
};
const BIN_MIN = 5;

interface Props {
  leagueId: number;
  matchRowId: number;
  ownTeamName: string;
  opponent: string;
  /** Saved-report snapshot — when set, no fetch happens and this is rendered. */
  preloaded?: VeoReportStats | null;
}

const TONE_STYLE: Record<string, { border: string; icon: React.ReactNode }> = {
  good: { border: "border-l-emerald-500", icon: <TrendingUp className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" /> },
  watch: { border: "border-l-amber-500", icon: <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" /> },
  info: { border: "border-l-sky-500", icon: <Info className="h-3.5 w-3.5 text-sky-500 shrink-0 mt-0.5" /> },
};

/** Unified moment timeline: goals (filled), shots (rings), corners (ticks). */
function MomentTimeline({ moments, maxMin, breaks, ticks, ownTeamName, opponent }: {
  moments: NonNullable<VeoReportStats["timeline"]>;
  maxMin: number; breaks: { minute: number; label: string }[]; ticks: number[]; ownTeamName: string; opponent: string;
}) {
  const W = 900, H = 130, padX = 14, midY = H / 2;
  const px = (m: number) => padX + (m / Math.max(maxMin, 1)) * (W - 2 * padX);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" style={{ maxHeight: 120 }}>
      <line x1={padX} y1={midY} x2={W - padX} y2={midY} stroke="hsl(var(--border))" />
      {breaks.map(b => (
        <g key={b.label}>
          <line x1={px(b.minute)} y1={14} x2={px(b.minute)} y2={H - 14} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
          <text x={px(b.minute) + 5} y={20} fontSize={11} fill="hsl(var(--muted-foreground))">{b.label}</text>
        </g>
      ))}
      {ticks.map((m) => (
        <text key={m} x={px(m)} y={H - 2} fontSize={10} fill="hsl(var(--muted-foreground))" textAnchor="middle">{formatVeoTimelineTick(m)}</text>
      ))}
      {moments.map((p, i) => {
        const cy = p.us ? midY - 22 : midY + 22;
        const color = p.us ? C_US : C_THEM;
        if (p.type === "corner") {
          return <line key={i} x1={px(p.min)} y1={p.us ? midY - 8 : midY + 2} x2={px(p.min)} y2={p.us ? midY - 2 : midY + 8}
            stroke={color} strokeWidth={2} opacity={0.55}><title>{`${Math.floor(p.min)}' — ${p.us ? ownTeamName : opponent} corner`}</title></line>;
        }
        return (
          <circle key={i} cx={px(p.min)} cy={cy} r={p.type === "goal" ? 8 : 5}
            fill={p.type === "goal" ? color : "transparent"} stroke={color} strokeWidth={2} opacity={0.9}>
            <title>{`${Math.floor(p.min)}' — ${p.us ? ownTeamName : opponent} ${p.type === "goal" ? "GOAL" : "shot"}`}</title>
          </circle>
        );
      })}
    </svg>
  );
}

export function VeoReportPanel({ leagueId, matchRowId, ownTeamName, opponent, preloaded }: Props) {
  const { leagueOptions } = useActiveLeague();
  const leagueName = leagueOptions.find((league) => league.id === leagueId)?.name;
  const timing = matchTimingForLeague(leagueName);
  const params = { leagueId, matchRowId };
  const { data: fetched } = useGetVeoReportStats(params, {
    query: { enabled: !preloaded, queryKey: getGetVeoReportStatsQueryKey(params) },
  });
  const data = preloaded ?? fetched;
  const pressureScale = usePressureScale(data?.momentum ?? []);

  // No linked Veo recording (or still loading) → render nothing at all.
  if (!data?.linked || !data.shots) return null;
  const { shots } = data;
  const maxMin = data.matchMinutes ?? timing.regulationMinutes;
  const chartTiming = maxMin === timing.regulationMinutes
    ? timing
    : { ...timing, regulationMinutes: maxMin };
  const ticks = matchTimelineTicks(chartTiming);
  const momentum = (data.momentum ?? []).filter((bin) => bin.min < maxMin);
  const findings = data.findings ?? [];
  const timeline = (data.timeline ?? []).map((moment) => ({
    ...moment,
    min: clampMatchMinute(moment.min, chartTiming),
  }));
  const tilt = (data.tilt ?? []).filter(
    (point) => point.min <= maxMin && (point.tiltDiff != null || point.passDiff != null),
  );
  const radar = data.radar ?? [];
  const total = shots.us + shots.them;
  const usPct = total > 0 ? Math.round((shots.us / total) * 100) : 50;
  const halfAt = Math.min(data.tiltHalfAt ?? maxMin / 2, maxMin);
  const breaks = data.periodMinutes
    ? veoPeriodBreaks(data.periodMinutes, timing)
    : [{ minute: halfAt, label: "HT" }];

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="report-section-title flex items-center gap-2">
          <Video className="h-4 w-4 text-muted-foreground" />What the video says (Veo)
        </CardTitle>
        <CardDescription className="text-xs">
          From the linked Veo recording — key findings first, then the match on one timeline, then the detail. Shots include goals.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {data.overview && <MatchReportOverview data={data.overview} teamName={ownTeamName} opponentName={opponent} homeAway={data.passProgression?.ownHomeAway ?? null} />}
        {data.passProgression && (
          <PassProgressionPanel data={data.passProgression} ownTeamName={ownTeamName} opponent={opponent} compact />
        )}
        {data.periodMinutes?.length === 3 && (
          <p className="text-xs text-muted-foreground">
            Three-period match · {data.periodMinutes.map(formatVeoDuration).join(" / ")} · {formatVeoDuration(maxMin)} played.
            {" "}Breaks excluded; original thirds retained.
          </p>
        )}
        {/* ── Key findings ── */}
        {findings.length > 0 && (
          <div className="space-y-1.5">
            {findings.map((f, i) => {
              const st = TONE_STYLE[f.tone] ?? TONE_STYLE.info;
              return (
                <div key={i} className={`flex items-start gap-2 rounded-md border border-l-4 ${st.border} bg-muted/30 px-3 py-2`}>
                  {st.icon}
                  <p className="text-xs leading-relaxed">{f.text}</p>
                </div>
              );
            })}
          </div>
        )}

        {/* ── Headline numbers: shots + possession ── */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="flex items-baseline justify-between text-sm">
              <span className="report-value text-xl font-bold" style={{ color: C_US }}>{shots.us}</span>
              <span className="text-xs text-muted-foreground">Shots · {ownTeamName} v {opponent}</span>
              <span className="report-value text-xl font-bold" style={{ color: C_THEM }}>{shots.them}</span>
            </div>
            <div className="mt-1.5 h-2 w-full rounded-full overflow-hidden bg-muted flex">
              <div style={{ width: `${usPct}%`, backgroundColor: C_US }} />
              <div style={{ width: `${100 - usPct}%`, backgroundColor: C_THEM }} />
            </div>
          </div>
          {data.possession && (
            <div>
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-semibold" style={{ color: C_US }}>{data.possession.usMin.toFixed(0)} min</span>
                <span className="text-xs text-muted-foreground">Possession · {data.possession.usPct.toFixed(0)}% {ownTeamName}</span>
                <span className="font-semibold" style={{ color: C_THEM }}>{data.possession.themMin.toFixed(0)} min</span>
              </div>
              <div className="mt-1.5 h-2 w-full rounded-full overflow-hidden bg-muted flex">
                <div style={{ width: `${data.possession.usPct}%`, backgroundColor: C_US }} />
                <div style={{ width: `${100 - data.possession.usPct}%`, backgroundColor: C_THEM }} />
              </div>
            </div>
          )}
        </div>

        {data.passesFrontThird && (
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md border p-3">
              <div className="text-xs text-muted-foreground">Passes front third</div>
              <div className="report-value text-2xl font-bold">{data.passesFrontThird.us}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">successful · Veo</div>
            </div>
            <div className="rounded-md border p-3">
              <div className="text-xs text-muted-foreground">Passes front third against</div>
              <div className="report-value text-2xl font-bold">{data.passesFrontThird.them}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">successful · Veo</div>
            </div>
          </div>
        )}

        {/* ── Unified moment timeline ── */}
        {timeline.length > 0 && (
          <div>
            <div className="flex items-start justify-between gap-2"><p className="text-xs font-medium mb-1">The match on one line — {ownTeamName} above, {opponent} below. Filled dots are goals, rings are shots, small ticks are corners.</p><ChartExplainer title="Match timeline" className="-mt-2" /></div>
            <MomentTimeline moments={timeline} maxMin={maxMin} breaks={breaks} ticks={ticks} ownTeamName={ownTeamName} opponent={opponent} />
          </div>
        )}

        {/* ── Momentum strip ── */}
        {momentum.length > 0 && (
          <div>
            <div className="flex items-start justify-between gap-2"><p className="text-xs font-medium mb-1">{data.attackingPressure ? "Attacking pressure — relative advantage, up to 3-minute rolling estimate, reset at breaks." : `Legacy attacking momentum — event-weighted, ${BIN_MIN}-min blocks.`}</p><ChartExplainer title={data.attackingPressure ? "Attacking momentum" : "Legacy attacking momentum"} content={data.attackingPressure?.note} className="-mt-2" /></div>
            {data.attackingPressure && <PressureScaleControl {...pressureScale} />}
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={momentum} stackOffset="sign" margin={{ left: -22, right: 6, top: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="min" type="number" domain={[0, maxMin]} {...AXIS} ticks={ticks.filter((tick) => tick < maxMin)} tickFormatter={(m) => `${m}'`} />
                <YAxis {...AXIS} domain={data.attackingPressure ? [-pressureScale.extent, pressureScale.extent] : ["auto", "auto"]}
                  ticks={data.attackingPressure ? pressureScale.ticks : undefined} />
                <Tooltip contentStyle={TOOLTIP_BOX} cursor={{ fill: "hsl(var(--muted)/0.3)" }}
                  formatter={(v: number, n) => [Math.abs(v).toFixed(1), n]}
                  labelFormatter={(m) => data.attackingPressure ? `${Number(m).toFixed(1)} min · trailing pressure window` : `${m}–${Number(m) + BIN_MIN} min`} />
                <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" />
                <Bar dataKey="us" name={ownTeamName} fill={C_US} stackId="m" />
                <Bar dataKey="them" name={opponent} fill={C_THEM} stackId="m" />
              </BarChart>
            </ResponsiveContainer>
            {data.attackingPressure && <p className="mt-2 text-xs text-muted-foreground">{data.attackingPressure.note}</p>}
          </div>
        )}

        {/* ── Field tilt line ── */}
        {tilt.length > 1 && (
          <div>
            <div className="flex items-start justify-between gap-2"><p className="text-xs font-medium mb-1">{data.attackingPressure ? "Attacking-pressure share" : "Legacy field tilt"} — above the line is {ownTeamName} pressure, below is {opponent} pressure{tilt.some((t) => t.passDiff != null) ? "; the dashed step is territory from possession in each attacking third, not attacking threat" : ""}.</p><ChartExplainer title={data.attackingPressure ? "Attacking-pressure share" : "Legacy field tilt"} className="-mt-2" /></div>
            <ResponsiveContainer width="100%" height={150}>
              <LineChart data={tilt} margin={{ left: -18, right: 6, top: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="min" type="number" domain={[0, maxMin]} ticks={ticks} {...AXIS} tickFormatter={formatVeoTimelineTick} />
                <YAxis {...AXIS} domain={[-50, 50]} tickFormatter={(v) => `${v > 0 ? "+" : ""}${v}`} />
                <Tooltip contentStyle={TOOLTIP_BOX}
                  formatter={(v: number, n) => [`${v > 0 ? `${ownTeamName} +` : v < 0 ? `${opponent} +` : ""}${Math.abs(v).toFixed(0)}`, n]}
                  labelFormatter={(m) => `around ${m}'`} />
                <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" />
                {breaks.map(b => <ReferenceLine key={b.label} x={b.minute} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" label={{ value: b.label, fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />)}
                <Line type="monotone" dataKey="tiltDiff" name={data.attackingPressure ? "Pressure share" : "Legacy threat tilt"} stroke={C_US} strokeWidth={2} dot={false} connectNulls={false} />
                {tilt.some((t) => t.passDiff != null) && (
                  <Line type="stepAfter" dataKey="passDiff" name="Territory" stroke={C_THEM} strokeWidth={1.5} strokeDasharray="5 4" dot={false} connectNulls />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* ── Match shape: share bars per metric ── */}
        {radar.length > 0 && (
          <div>
            <div className="flex items-start justify-between gap-2"><p className="text-xs font-medium mb-1.5">Match shape — {ownTeamName} share of each battle.</p><ChartExplainer title="Match shape" className="-mt-2" /></div>
            <div className="space-y-1.5">
              {radar.map((r) => (
                <div key={r.metric} className="flex items-center gap-2 text-xs">
                  <span className="w-20 text-muted-foreground shrink-0">{r.metric}</span>
                  <span className="w-14 text-right font-medium shrink-0" style={{ color: C_US }}>{r.rawUs}</span>
                  <div className="h-2 flex-1 rounded-full overflow-hidden bg-muted flex">
                    <div style={{ width: `${r.us}%`, backgroundColor: C_US }} />
                    <div style={{ width: `${r.them}%`, backgroundColor: C_THEM }} />
                  </div>
                  <span className="w-14 font-medium shrink-0" style={{ color: C_THEM }}>{r.rawThem}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
