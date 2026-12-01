// Match identity block: who played whom, where, and who scored. Prop-only.
// Home/away is only shown when the report says so — never inferred from labels.
import type { MatchReportResponse, MatchReportGoal } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ChartExplainer } from "@/components/ChartExplainer";
import { hubMatchTypeLabel } from "@/lib/hubMatchType";

const fmtMin = (m: number | null) => (m == null ? "min unknown" : `${m}'`);

function ScorerList({ goals, tone, testId, align }: { goals: MatchReportGoal[]; tone: string; testId: string; align: "left" | "right" }) {
  if (goals.length === 0) return <p className="text-xs text-muted-foreground">None recorded</p>;
  return (
    <ul className="space-y-1" data-testid={testId}>
      {goals.map((g, i) => (
        <li key={i} className={`flex items-baseline gap-2 text-sm min-w-0 ${align === "right" ? "justify-end" : ""}`}>
          <span className={`font-mono text-xs shrink-0 ${align === "right" ? "order-last" : ""} ${g.minute == null ? "text-muted-foreground italic" : tone}`}>{fmtMin(g.minute)}</span>
          <span className={`min-w-0 break-words ${g.scorer ? "" : "italic text-muted-foreground"}`}>
            {g.scorer ?? "Scorer not recorded"}
            {g.assist && <span className="text-xs text-muted-foreground"> · assist {g.assist}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function MatchReportIdentity({ report }: { report: MatchReportResponse }) {
  const h = report.header;
  const ownName = h.clubName?.trim() || "Your team";
  const known = h.homeAway === "H" || h.homeAway === "A";
  const ourHome = h.homeAway === "H";
  const sf = h.goalsScored ?? null;
  const sa = h.goalsConceded ?? null;
  const own = { name: ownName, score: sf, ours: true };
  const opp = { name: h.opponent, score: sa, ours: false };
  const [left, right] = known && !ourHome ? [opp, own] : [own, opp];
  const ourGoals = report.goals.filter(g => g.ours);
  const theirGoals = report.goals.filter(g => !g.ours);
  const recordedFor = sf != null && ourGoals.length < sf ? sf - ourGoals.length : 0;
  const recordedAgainst = sa != null && theirGoals.length < sa ? sa - theirGoals.length : 0;
  const nonLadder = h.matchType && h.matchType !== "competitive";

  const side = (t: typeof own, label: string, align: "left" | "right") => (
    <div className={`min-w-0 row-start-2 sm:row-start-1 ${align === "right" ? "col-start-2 sm:col-start-3 text-right" : "col-start-1"}`}>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`text-lg sm:text-xl font-bold break-words leading-tight ${t.ours ? "text-[hsl(var(--team-us,var(--primary)))]" : "text-[hsl(var(--team-them,var(--foreground)))]"}`} data-testid={t.ours ? "text-own-team" : "text-opponent-team"}>{t.name}</div>
    </div>
  );

  const scorers = (t: typeof own, align: "left" | "right") => {
    const goals = t.ours ? ourGoals : theirGoals;
    const missing = t.ours ? recordedFor : recordedAgainst;
    const tone = t.ours ? "text-[hsl(var(--team-us,var(--primary)))]" : "text-[hsl(var(--team-them,var(--chart-5)))]";
    const border = align === "right"
      ? t.ours ? "border-r-4 border-r-[hsl(var(--team-us,var(--chart-1)))]" : "border-r-4 border-r-[hsl(var(--team-them,var(--chart-5)))]"
      : t.ours ? "border-l-4 border-l-[hsl(var(--team-us,var(--chart-1)))]" : "border-l-4 border-l-[hsl(var(--team-them,var(--chart-5)))]";
    return (
      <div className={`min-w-0 rounded-md border p-3 ${border} ${align === "right" ? "text-right" : ""}`} data-testid={`scorers-${align}`}>
        <div className="text-xs font-medium mb-1.5">Scorers · {t.name}</div>
        <ScorerList goals={goals} tone={tone} testId={t.ours ? "list-our-scorers" : "list-conceded-scorers"} align={align} />
        {missing > 0 && <p className="mt-1 text-[11px] text-muted-foreground">{missing} goal{missing > 1 ? "s" : ""} without a scorer record.</p>}
      </div>
    );
  };

  return (
    <Card data-testid="card-match-identity">
      <CardContent className="pt-4 pb-4 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground min-w-0">
            <Badge variant="outline" className="font-mono">{known ? (ourHome ? "HOME" : "AWAY") : "Home/away unknown"}</Badge>
            <span>{h.matchDate ?? "Date unknown"}</span>
            <span>·</span>
            <span className="break-words">{h.venue ?? "Venue unknown"}</span>
            {nonLadder && <Badge variant="outline" className="text-amber-400 border-amber-500/40">{hubMatchTypeLabel(h.matchType)} · not on ladder</Badge>}
          </div>
          <ChartExplainer title="Match identity" className="-mt-2 -mr-2"
            explanation={{
              shows: "Teams, score, date, venue and goal records saved in the Hub.",
              read: `Home is on the left when known; otherwise ${ownName} is shown first and home/away is marked unknown. Each scorer list follows its team's side of the scoreline.`,
              caution: "Missing scorer names or minutes are never guessed. A saved report uses only its frozen snapshot, so older reports may not include team orientation.",
            }} />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-5 py-1">
          {side(left, known ? "Home" : left.ours ? "Us" : "Opponent", "left")}
          <div className="report-value col-span-2 row-start-1 sm:col-span-1 sm:col-start-2 text-center font-mono text-3xl sm:text-4xl font-bold" data-testid="text-scoreline"
            aria-label={`Score ${left.name} ${left.score ?? "unknown"}, ${right.name} ${right.score ?? "unknown"}`}>
            {left.score ?? "–"}<span className="text-muted-foreground mx-1.5">:</span>{right.score ?? "–"}
          </div>
          {side(right, known ? "Away" : right.ours ? "Us" : "Opponent", "right")}
        </div>
        {(sf == null || sa == null) && <p className="text-xs text-muted-foreground">Final score not recorded.</p>}

        <div className="grid gap-3 sm:grid-cols-2">
          {scorers(left, "left")}
          {scorers(right, "right")}
        </div>
        <p className="text-[11px] text-muted-foreground">Source: official Hub match record.{!known ? " Home/away not stored for this report." : ""}</p>
      </CardContent>
    </Card>
  );
}
