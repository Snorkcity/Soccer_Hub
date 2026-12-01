import type { VeoReportBadge, VeoPassProgression } from "@workspace/api-zod";
import { seasonKey, type ParsedPlayer } from "./veoAnalytics2Parser";
import type { MesEventRow } from "./veo";
import type { FootballFacts } from "./footballReportFacts";

export const footballMetrics = [
  ["goals", "Goals"], ["assists", "Assists"], ["duels", "Duels"], ["tackles", "Tackles"],
  ["looseRecoveries", "Loose-ball recoveries"], ["interceptions", "Interceptions"], ["dribbles", "Dribbles"],
] as const;
const eventTypes: Record<string, string> = { goals: "goal", assists: "assist", duels: "duel", tackles: "tackle",
  looseRecoveries: "loose", interceptions: "interception", dribbles: "dribble" };
const eventType = (e: MesEventRow) => String(e.eventType ?? "").replace(/^Football/i, "").toLowerCase();
const side = (e: MesEventRow) => String(e.team ?? "").toLowerCase();
const named = (p: ParsedPlayer) => p.identity.hubPlayerName ?? p.identity.veoPlayerName
  ?? (p.identity.jerseyNumber != null ? `Jersey #${p.identity.jerseyNumber}` : "Unidentified player");

/** Sources never share a denominator merely because they describe the same action. */
export function attachFootballBadgeEvidence(badges: VeoReportBadge[], input: {
  players: ParsedPlayer[]; veoMatchId: string; opponent: string; events: MesEventRow[] | null;
  progression: VeoPassProgression; facts?: FootballFacts;
  identities?: Map<string, { key: string; name: string; linkedIdentity: boolean }>;
}) {
  const { players, events, facts, progression } = input;
  for (const badge of badges) {
    const metric = footballMetrics.find(([key]) => key === badge.key)?.[0];
    const official = (metric === "goals" && facts?.goals != null) || (metric === "assists" && facts != null);
    if (metric) {
      const own = players.flatMap((p, i) => {
        const value = p.metrics[metric];
        if (p.team.side !== "own" || value == null) return [];
        const key = seasonKey(p, input.veoMatchId, i);
        return [{ key, name: named(p), value, linkedIdentity: !key.includes(":match:") }];
      });
      const contributions = official ? facts!.players.flatMap(p => p[metric as "goals" | "assists"] == null ? [] :
        [{ key: p.key, name: p.name, value: p[metric as "goals" | "assists"]!, linkedIdentity: p.linkedIdentity }]) : own;
      if (official) {
        badge.value = metric === "goals" ? facts!.goals : facts!.assists;
        badge.source = badge.value == null ? "Unavailable" : metric === "goals" && facts!.scoreKnown !== false ? "Hub scoreline" : "Hub goal records";
        badge.detail = metric === "goals" ? `${facts!.scoreKnown === false ? "Recorded Hub goals only; full score unavailable" : "Confirmed score"}; own goals and unresolved scorers stay unassigned.`
          : `${facts!.assistsComplete ? "Complete" : "Partial"} assist attribution in confirmed Hub goal records; no Veo substitution.`;
      }
      const rawOwn = events?.filter(e => side(e) === "own" && eventType(e) === eventTypes[metric]);
      const rawOpponent = events?.filter(e => ["opponent", "opp"].includes(side(e)) && eventType(e) === eventTypes[metric]);
      const oppSummary = players.filter(p => p.team.side === "opponent" && p.metrics[metric] != null);
      const oppValue = metric === "goals" && facts?.opponentGoals != null ? facts.opponentGoals
        : oppSummary.length ? oppSummary.reduce((sum, p) => sum + p.metrics[metric]!, 0)
        : rawOpponent?.length ? rawOpponent.length : null;
      badge.opponent = { name: input.opponent, value: oppValue,
        source: metric === "goals" && facts?.opponentGoals != null ? "Hub scoreline"
          : oppSummary.length ? "Veo opponent player summary" : oppValue != null ? "Veo raw events" : "Unavailable",
        detail: oppSummary.length ? "Attributed opponent summaries only." : "Opponent player summaries unavailable; raw events, when present, are separate coverage — not a like-for-like comparison." };
      const sum = contributions.reduce((n, p) => n + p.value, 0);
      if (official && badge.value != null && sum > badge.value)
        badge.detail += " Named goal records exceed the recorded total; counts disagree and no remainder is calculated.";
      badge.breakdown = {
        source: badge.source,
        coverage: official ? badge.detail
          : `${contributions.length} own-team summary rows with this metric. ${rawOwn == null ? "Raw event coverage unavailable." : `${rawOwn.length} raw events separately observed; summary and events may disagree.`}`,
        players: contributions.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
        // Summary counts cannot be subtracted from raw counts: count only raw
        // events without a safely attributed shirt in that SAME feed.
        unassigned: official ? badge.value == null || sum > badge.value ? null : badge.value - sum
          : rawOwn == null ? null : rawOwn.filter(e => {
            if (e.playerJersey == null || String(e.playerJersey).trim() === "") return true;
            return !input.identities?.has(`own:${Number(e.playerJersey)}`);
          }).length,
        eventTotal: official ? null : rawOwn?.length ?? null,
      };
      if (metric === "goals" && !facts && badge.source === "Hub scoreline") {
        badge.breakdown = { source: badge.source, coverage: "Confirmed score only; Hub player attribution was not supplied.",
          players: [], unassigned: badge.value, eventTotal: null };
      }
    }
    if (["completed", "forward", "forwardAttempts", "attempted", "progressiveCompleted", "finalThirdEntries", "withinFinalThird", "sideways", "backward",
      "averageLengthMetres", "averageEntryLengthMetres"].includes(badge.key)) {
      const key = ({ forward: "completedForward", forwardAttempts: "forward" } as Record<string, string>)[badge.key] ?? badge.key;
      const field = key as keyof typeof progression.own;
      const classified = !["completed", "attempted"].includes(badge.key);
      const contributions = progression.players.filter(p => p.side === "own" && p.jersey != null
        && p.counts[field] != null && (!classified || p.counts.located > 0)
        && (badge.key !== "progressiveCompleted" || p.counts.completedLocated > 0)).map(p => {
        const identity = input.identities?.get(p.key);
        return { key: identity?.key ?? `own:match:${input.veoMatchId}:${p.key}`, name: identity?.name ?? p.name,
          linkedIdentity: identity?.linkedIdentity ?? false, value: p.counts[field] ?? 0 };
      });
      const sum = contributions.reduce((s, p) => s + p.value, 0);
      badge.breakdown = { source: badge.source, coverage: `${progression.own.located}/${progression.own.attempted} attempts located; player counts use the same pass-event feed.`,
        players: contributions.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
        eventTotal: badge.value, unassigned: badge.value != null && sum <= badge.value ? badge.value - sum : null };
      badge.opponent = { name: input.opponent,
        value: progression.available && (!classified || progression.opponent.located > 0)
          && (badge.key !== "progressiveCompleted" || progression.opponent.completedLocated > 0)
          ? progression.opponent[field] ?? null : null,
        source: classified ? "Veo located pass events" : "Veo pass events",
        detail: `${progression.opponent.located}/${progression.opponent.attempted} opponent attempts and ${progression.opponent.completedLocated}/${progression.opponent.completed} completions located.` };
    }
  }
  return badges;
}
