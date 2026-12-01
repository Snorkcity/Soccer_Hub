// Veo overview for the Football Match Report: source-labelled badges,
// conversion meters and a 9-zone pass-origin pitch. Prop-only, no fetching.
import type { VeoReportBadge, VeoReportConversion, VeoReportOverview } from "@workspace/api-client-react";
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { PairRow, ComparisonHeading } from "./PassComparison";
import { resolveOrientation, type HomeAway } from "./passComparison";
import { ChartExplainer } from "@/components/ChartExplainer";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useId, useRef, useState } from "react";

const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

function BadgeBody({ b }: { b: VeoReportBadge }) {
  return (
    <>
      <div className="text-xs font-medium text-muted-foreground break-words">{b.label}</div>
      <div className="report-value text-2xl font-bold mt-0.5">
        {b.value == null ? <span className="text-sm text-muted-foreground">No data</span> : <>
          {fmtNum(b.value)}{b.unit && <span className="text-xs font-normal text-muted-foreground ml-0.5">{b.unit}</span>}
          {b.total != null && <span className="text-xs font-normal text-muted-foreground"> / {fmtNum(b.total)}</span>}
        </>}
      </div>
      <div className="text-[11px] text-muted-foreground break-words">{b.source}</div>
      {b.detail && <div className="text-[11px] text-muted-foreground/80 break-words mt-0.5">{b.detail}</div>}
      {b.opponent && (
        <div className="mt-1 border-t pt-1 text-[11px] text-muted-foreground break-words" data-testid={`badge-opponent-${b.key}`}>
          <span>{b.opponent.name}: </span>
          <span className="font-medium text-foreground/80 tabular-nums">{b.opponent.value == null ? "No data" : fmtNum(b.opponent.value)}</span>
          <div className="text-muted-foreground/80">{b.opponent.source}{b.opponent.detail ? ` · ${b.opponent.detail}` : ""}</div>
        </div>
      )}
    </>
  );
}

function BreakdownDialog({ b, open, setOpen, triggerRef }: { b: VeoReportBadge; open: boolean; setOpen: (o: boolean) => void; triggerRef: React.RefObject<HTMLButtonElement | null> }) {
  const bd = b.breakdown!;
  const players = [...bd.players].sort((x, y) => y.value - x.value || x.name.localeCompare(y.name));
  const assigned = players.reduce((s, p) => s + p.value, 0);
  return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="report-scope max-w-md max-h-[85dvh] overflow-y-auto" data-testid={`dialog-breakdown-${b.key}`}
          onCloseAutoFocus={event => { event.preventDefault(); triggerRef.current?.focus(); }}>
          <DialogHeader>
            <DialogTitle>{b.label} — by player</DialogTitle>
            <DialogDescription className="text-xs">Source: {bd.source} · Coverage: {bd.coverage}</DialogDescription>
          </DialogHeader>
          {players.length === 0 ? (
            <p className="text-xs text-muted-foreground rounded-md border border-dashed p-3">No events were attributed to a named player.</p>
          ) : (
            <ol className="divide-y rounded-md border text-sm">
              {players.map(p => (
                <li key={p.key} className="flex items-center justify-between gap-3 px-3 py-2" data-testid={`row-breakdown-${b.key}-${p.key}`}>
                  <span className="min-w-0 break-words">{p.name}{!p.linkedIdentity && <span className="ml-1 text-[11px] text-muted-foreground">(unlinked Veo name)</span>}</span>
                  <span className="font-semibold tabular-nums">{fmtNum(p.value)}</span>
                </li>
              ))}
            </ol>
          )}
          <div className="space-y-1 text-xs text-muted-foreground">
            <div className="flex justify-between"><span>{bd.source.startsWith("Hub") ? "Unassigned (Hub total)" : "Unassigned (raw events)"}</span><span className="tabular-nums" data-testid={`text-unassigned-${b.key}`}>{bd.unassigned == null ? "Unknown" : fmtNum(bd.unassigned)}</span></div>
            <div className="flex justify-between"><span>Attributed to players</span><span className="tabular-nums">{fmtNum(assigned)}</span></div>
            {bd.eventTotal != null && <div className="flex justify-between"><span>Veo event total (separate coverage)</span><span className="tabular-nums">{fmtNum(bd.eventTotal)}</span></div>}
            {b.value != null && bd.eventTotal != null && bd.eventTotal !== b.value && (
              <p className="pt-1">The tile value ({fmtNum(b.value)}, {b.source}) comes from a different source than these events and is not reconciled with them.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
  );
}

function BadgeTile({ b }: { b: VeoReportBadge }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const bd = b.breakdown;
  if (!bd) {
    return <div className="report-tile rounded-md border p-3 min-w-0" data-testid={`badge-${b.key}`}><BadgeBody b={b} /></div>;
  }
  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)} data-testid={`badge-${b.key}`}
        aria-haspopup="dialog" aria-label={`${b.label}: show player breakdown`}
        className="report-tile rounded-md border p-3 min-w-0 text-left hover-elevate active-elevate-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <BadgeBody b={b} />
        <div className="mt-1 flex items-center gap-0.5 text-[11px] text-primary">Player breakdown<ChevronRight className="h-3 w-3" /></div>
      </button>
      <BreakdownDialog b={b} open={open} setOpen={setOpen} triggerRef={triggerRef} />
    </>
  );
}

function BadgeGroup({ title, badges, explain }: { title: string; badges: VeoReportBadge[]; explain: string }) {
  return (
    <section>
      <div className="flex items-start justify-between gap-2">
        <p className="report-section-title mb-2">{title}</p>
        <ChartExplainer title={title} explanation={{ shows: explain,
          read: "Read each tile together with its printed source and denominator. A real zero is retained; unavailable values are not zero.",
          caution: "Summary totals can differ from raw event records. These actions are not automatically successful, and no comparison with earlier matches is implied." }} className="-mt-2" />
      </div>
      {badges.length === 0 ? (
        <p className="text-xs text-muted-foreground rounded-md border border-dashed p-3">No {title.toLowerCase()} data for this match.</p>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {badges.map(b => <BadgeTile key={b.key} b={b} />)}
        </div>
      )}
    </section>
  );
}

function ConversionRing({ c }: { c: VeoReportConversion }) {
  const a = c.attempts, g = c.goals;
  const invalid = a != null && g != null && (g > a || g < 0 || a < 0);
  const ok = a != null && g != null && a > 0 && !invalid;
  const pct = ok ? (g! / a!) * 100 : null;
  const R = 26, C = 2 * Math.PI * R;
  const reason = a == null || g == null ? "Not recorded" : invalid ? "Inconsistent counts" : a === 0 ? "No attempts" : "";
  return (
    <div className="report-tile flex items-center gap-3 rounded-md border p-3 min-w-0" data-testid={`conversion-${c.key}`}>
      <svg viewBox="0 0 64 64" className="h-14 w-14 shrink-0" role="img"
        aria-label={pct != null ? `${c.label}: ${pct.toFixed(1)}%, ${g} goals from ${a} attempts` : `${c.label}: unavailable, ${reason}`}>
        <circle cx="32" cy="32" r={R} fill="none" stroke="hsl(var(--muted))" strokeWidth="6" />
        {pct != null && pct > 0 && (
          <circle cx="32" cy="32" r={R} fill="none" stroke="hsl(var(--chart-1))" strokeWidth="6" strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * C} ${C}`} transform="rotate(-90 32 32)" />
        )}
        <text x="32" y="37" textAnchor="middle" fontSize="14" fontWeight="700" fill="hsl(var(--foreground))">
          {pct != null ? `${pct.toFixed(0)}%` : "n/a"}
        </text>
      </svg>
      <div className="min-w-0">
        <div className="text-xs font-medium break-words">{c.label}</div>
        {pct != null ? (
          <div className="text-xs text-muted-foreground tabular-nums">{pct.toFixed(1)}% · {g} goal{g === 1 ? "" : "s"} / {a} attempt{a === 1 ? "" : "s"}</div>
        ) : (
          <div className="text-xs text-muted-foreground">Unavailable · {reason}{invalid ? ` (${g} goals / ${a} attempts)` : ""}</div>
        )}
      </div>
    </div>
  );
}

const ROWS = ["Left", "Centre", "Right"];
const COLS = ["Defensive", "Middle", "Attacking"];

function PassZonePitch({ zones, located }: { zones: number[]; located: number | null }) {
  const valid = zones.length === 9 && located != null && located > 0;
  if (!valid) {
    return <p className="text-xs text-muted-foreground rounded-md border border-dashed p-4 text-center" data-testid="text-zones-no-data">
      No located pass data for this match — zone shares cannot be shown.
    </p>;
  }
  const W = 300, H = 195, cw = W / 3, rh = H / 3;
  const max = Math.max(...zones, 1);
  const pcts = zones.map(z => (z / located!) * 100);
  const shownSum = pcts.reduce((s, p) => s + Number(p.toFixed(1)), 0);
  const zoneSum = zones.reduce((s, z) => s + z, 0);
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-[11px] text-muted-foreground"><span>Own goal</span><span>Attacking direction →</span></div>
      <svg viewBox={`-4 -4 ${W + 8} ${H + 8}`} className="w-full h-auto max-w-xl" role="img"
        aria-label={`Completed pass origins by zone, ${located} located passes`}>
        {zones.map((z, i) => {
          const r = Math.floor(i / 3), c = i % 3;
          return (
            <g key={i}>
              <rect x={c * cw} y={r * rh} width={cw} height={rh} fill="hsl(var(--team-us, var(--chart-1)))" fillOpacity={0.06 + 0.5 * (z / max)} />
              <text x={c * cw + cw / 2} y={r * rh + rh / 2} textAnchor="middle" fontSize="15" fontWeight="600" fill="hsl(var(--foreground))">{pcts[i].toFixed(1)}%</text>
              <text x={c * cw + cw / 2} y={r * rh + rh / 2 + 16} textAnchor="middle" fontSize="10" fill="hsl(var(--muted-foreground))">{z} pass{z === 1 ? "" : "es"}</text>
              <title>{`${ROWS[r]} · ${COLS[c]} third: ${z} of ${located} (${pcts[i].toFixed(1)}%)`}</title>
            </g>
          );
        })}
        <g fill="none" stroke="hsl(var(--foreground))" strokeOpacity={0.45} strokeWidth={1.2}>
          <rect x={0} y={0} width={W} height={H} />
          <line x1={W / 2} y1={0} x2={W / 2} y2={H} />
          <circle cx={W / 2} cy={H / 2} r={22} />
          <rect x={0} y={H / 2 - 45} width={36} height={90} />
          <rect x={W - 36} y={H / 2 - 45} width={36} height={90} />
        </g>
        <g stroke="hsl(var(--border))" strokeDasharray="3 3">
          <line x1={cw} y1={0} x2={cw} y2={H} /><line x1={2 * cw} y1={0} x2={2 * cw} y2={H} />
          <line x1={0} y1={rh} x2={W} y2={rh} /><line x1={0} y1={2 * rh} x2={W} y2={2 * rh} />
        </g>
      </svg>
      <div className="grid grid-cols-3 max-w-xl text-[11px] text-muted-foreground text-center"><span>Defensive third</span><span>Middle third</span><span>Attacking third</span></div>
      <p className="text-[11px] text-muted-foreground">
        Rows top to bottom: left, centre, right relative to our attack. Shares of {located} located completed passes, 1 decimal
        {Math.abs(shownSum - 100) >= 0.05 ? ` — shown values sum to ${shownSum.toFixed(1)}% due to rounding` : ""}.
        {zoneSum !== located ? ` Zone counts total ${zoneSum}.` : ""}
      </p>
    </div>
  );
}

/** Progressive passes always sit in the last distribution slot. */
function orderDistribution(list: VeoReportBadge[]): VeoReportBadge[] {
  const prog = list.filter(b => /progress/i.test(b.key) || /progress/i.test(b.label));
  return [...list.filter(b => !prog.includes(b)), ...prog];
}

/** Like-for-like only when both sides name exactly the same source. */
function sameSource(b: VeoReportBadge): boolean {
  return b.value != null && b.opponent?.value != null && b.source !== "Unavailable"
    && b.opponent.source.trim().toLowerCase() === b.source.trim().toLowerCase();
}

function valueText(v: number | null, b?: VeoReportBadge) {
  if (v == null) return <span className="text-sm font-normal text-muted-foreground">No data</span>;
  return <>{fmtNum(v)}{b?.unit && <span className="ml-0.5 text-xs font-normal text-muted-foreground">{b.unit}</span>}{b?.total != null && <span className="text-xs font-normal text-muted-foreground"> / {fmtNum(b.total)}</span>}</>;
}

function CompareRow({ b, ownLeft, ownName, oppName }: { b: VeoReportBadge; ownLeft: boolean; ownName: string; oppName: string }) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const detailId = useId();
  const like = sameSource(b);
  const own = { value: b.value, display: valueText(b.value, b), context: like ? undefined : <span>{ownName} · {b.source}</span> };
  const opp = b.opponent
    ? { value: b.opponent.value, display: valueText(b.opponent.value, { ...b, total: null }), context: like ? undefined : <span>{b.opponent.name || oppName} · {b.opponent.source}</span> }
    : { value: null, display: <span className="text-sm font-normal text-muted-foreground">Not recorded</span>, context: <span>No {oppName} figure in this feed</span> };
  const left = ownLeft ? own : opp, right = ownLeft ? opp : own;
  const col = (us: boolean) => `hsl(var(${us ? "--team-us" : "--team-them"}))`;
  return (
    <div data-testid={`compare-${b.key}`}>
      <PairRow id={b.key} label={b.label} left={left} right={right} bar={like}
        leftColor={col(ownLeft)} rightColor={col(!ownLeft)} />
      <div className="-mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pb-2 text-[11px]">
        {like ? <span className="text-muted-foreground">Same source: {b.source}</span>
          : b.opponent ? <span className="text-amber-500">Separate coverage, not like-for-like</span> : null}
        <button type="button" onClick={() => setDetails(d => !d)} aria-expanded={details} aria-controls={detailId}
          className="inline-flex items-center gap-0.5 text-muted-foreground underline-offset-2 hover:underline" data-testid={`button-evidence-${b.key}`}>
          Evidence<ChevronDown className={`h-3 w-3 transition-transform ${details ? "rotate-180" : ""}`} />
        </button>
        {b.breakdown && (
          <button ref={triggerRef} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`${b.label}: show ${ownName} player breakdown`}
            className="inline-flex items-center gap-0.5 text-primary underline-offset-2 hover:underline" data-testid={`button-breakdown-${b.key}`}>
            {ownName} players<ChevronRight className="h-3 w-3" />
          </button>
        )}
      </div>
      {details && (
        <div id={detailId} className="mb-2 space-y-1 rounded-md bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground" data-testid={`text-evidence-${b.key}`}>
          <p><span className="font-medium text-foreground/80">{ownName}:</span> {b.source}{b.detail ? ` · ${b.detail}` : ""}</p>
          {b.opponent
            ? <p><span className="font-medium text-foreground/80">{b.opponent.name || oppName}:</span> {b.opponent.source}{b.opponent.detail ? ` · ${b.opponent.detail}` : ""}</p>
            : <p>No opponent figure is available for this metric; nothing is inferred.</p>}
          {b.opponent && !like && <p>The two counts come from different sources or coverage (for example a summary total against raw events, or Hub against Veo). Read each on its own; no share is drawn.</p>}
          <p>A real zero is retained; unavailable values are not zero. Actions are not automatically successful.</p>
        </div>
      )}
      {b.breakdown && <BreakdownDialog b={b} open={open} setOpen={setOpen} triggerRef={triggerRef} />}
    </div>
  );
}

function ComparisonView({ data, homeAway, ownName, oppName }: { data: VeoReportOverview; homeAway: HomeAway; ownName: string; oppName: string }) {
  const { ownLeft, verified } = resolveOrientation(homeAway);
  const leftName = ownLeft ? ownName : oppName, rightName = ownLeft ? oppName : ownName;
  const leftTag = verified ? "Home" : "Club";
  const rightTag = verified ? "Away" : "Opponent";
  const groups: [string, VeoReportBadge[]][] = [["Attacking", data.attacking], ["Defending", data.defending], ["Distribution", orderDistribution(data.distribution)]];
  return (
    <div className="report-tile rounded-md border px-3 pb-1 sm:px-4" data-testid="overview-comparison">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-x-3 border-b py-2">
        <div className="min-w-0"><div className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground" data-testid="text-left-tag">{leftTag}</div>
          <div className="break-words text-sm font-semibold" style={{ color: `hsl(var(${ownLeft ? "--team-us" : "--team-them"}))` }}>{leftName}</div></div>
        <div className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground">v</div>
        <div className="min-w-0 text-right"><div className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground" data-testid="text-right-tag">{rightTag}</div>
          <div className="break-words text-sm font-semibold" style={{ color: `hsl(var(${ownLeft ? "--team-them" : "--team-us"}))` }}>{rightName}</div></div>
      </div>
      {!verified && <p className="pt-2 text-center text-[11px] text-muted-foreground" data-testid="text-orientation-unverified">Home/away not recorded for this snapshot; {ownName} shown left as Club.</p>}
      {groups.map(([title, list]) => (
        <div key={title}>
          <ComparisonHeading testid={`heading-compare-${title.toLowerCase()}`}>{title}</ComparisonHeading>
          {list.length === 0 ? <p className="py-2 text-center text-xs text-muted-foreground">No {title.toLowerCase()} data for this match.</p>
            : list.map(b => <CompareRow key={b.key} b={b} ownLeft={ownLeft} ownName={ownName} oppName={oppName} />)}
        </div>
      ))}
      <p className="border-t py-2 text-[11px] text-muted-foreground">Share bars appear only when both sides use the same source. Opponent player detail is not available.</p>
    </div>
  );
}

export function MatchReportOverview({ data, teamName = "Your team", homeAway = null, opponentName = "Opponent" }: { data: VeoReportOverview; teamName?: string; homeAway?: "Home" | "Away" | null; opponentName?: string }) {
  const [view, setView] = useState<"comparison" | "badges">("comparison");
  if (!data.available) {
    return <p className="text-xs text-muted-foreground rounded-md border border-dashed p-3">Veo overview unavailable for this recording.{data.warning ? ` ${data.warning}` : ""}</p>;
  }
  const located = data.locatedPasses, completed = data.completedPasses;
  return (
    <div className="space-y-5" data-testid="veo-match-overview">
      {data.warning && (
        <div className="flex items-start gap-2 rounded-md border border-l-4 border-l-amber-500 bg-muted/30 px-3 py-2">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed">{data.warning}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <p className="report-section-title">Match overview</p>
          <ChartExplainer title="Match overview" explanation={{
            shows: "Attacking, defending and distribution totals, with verified home team left and away team right.",
            read: "Use Comparison for paired values or Badges for tiles. Evidence opens each measure's source and coverage; player breakdowns apply to our club only.",
            caution: "Different sources are not like-for-like and have no share bar. Missing evidence is not zero. Duel involvement is not a duel won, and progressive passes do not prove a line break.",
          }} />
        </div>
        <div role="group" aria-label="Overview layout" className="inline-flex rounded-md border p-0.5">
          {(["comparison", "badges"] as const).map(v => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} data-testid={`toggle-overview-${v}`}
              className={`rounded px-3 py-1 text-xs font-medium ${view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover-elevate"}`}>
              {v === "comparison" ? "Comparison" : "Badges"}
            </button>
          ))}
        </div>
      </div>
      {view === "comparison" ? <ComparisonView data={data} homeAway={homeAway} ownName={teamName} oppName={opponentName} /> : <>
      <BadgeGroup title="Attacking overview" badges={data.attacking} explain={`${teamName}'s attacking output this match. Each tile names its source; Veo event counts depend on camera tagging and can miss or mis-assign actions.`} />
      <BadgeGroup title="Defending overview" badges={data.defending} explain="Recorded defensive actions and contests, not necessarily actions won. Each tile names its source; no season baseline is implied." />
      <BadgeGroup title="Distribution overview" badges={orderDistribution(data.distribution)} explain="How we moved the ball. Pass counts come from Veo event tagging; totals show the denominator used. Progressive passes sit in the last slot." />
      </>}

      <section>
        <div className="flex items-start justify-between gap-2">
          <p className="report-section-title mb-2">Conversion — goals from attempts</p>
          <ChartExplainer title="Conversion" explanation={{
            shows: "Veo scoring-shot outcomes divided by Veo attempts, with separate overall, inside-box and outside-box percentages. Goals are already part of attempts and are never added again.",
            read: "Read each percentage alongside goals/attempts. Box categories use only attempts with coordinates and a known period direction; the boundary assumes a nominal 105 × 68 m pitch.",
            caution: "This is observed finishing, not expected goals or chance quality. Crosses may be mislabelled as shots. Missing or inconsistent scoring outcomes and no-attempt categories are unavailable, not 0%. Small denominators are volatile.",
          }} className="-mt-2" />
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {data.conversion.map(c => <ConversionRing key={c.key} c={c} />)}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">Source: Veo scoring-shot outcomes and attempts, not the official scoreline. Located attempts only for the box split. Small attempt counts swing percentages heavily.</p>
      </section>

      <section>
        <div className="flex items-start justify-between gap-2">
          <p className="report-section-title mb-2">Where our completed passes started</p>
          <ChartExplainer title="Pass origin zones" explanation={{
            shows: "Origins of completed Veo pass events in a three-by-three pitch grid. All periods are aligned to attack left to right.",
            read: "Each number is that zone's share of located completed passes; counts and the located/completed coverage are printed. Percentages may sum slightly above or below 100% after rounding.",
            caution: "This is not possession time, pass receptions or evidence of penetration. Passes without usable origin coordinates or period direction are excluded, never assigned to a guessed zone.",
          }} className="-mt-2" />
        </div>
        <PassZonePitch zones={data.passZones} located={located} />
        <p className="mt-1 text-[11px] text-muted-foreground">
          Source: Veo pass locations · coverage {located ?? "unknown"} located of {completed ?? "unknown"} completed passes
          {located != null && completed != null && completed > 0 ? ` (${((located / completed) * 100).toFixed(1)}%)` : ""}.
        </p>
      </section>
    </div>
  );
}
