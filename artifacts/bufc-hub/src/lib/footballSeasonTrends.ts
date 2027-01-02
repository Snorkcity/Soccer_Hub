import type { FootballSeasonPlayer } from "@workspace/api-client-react";

export interface FootballTrendMetric {
  key: string;
  label: string;
  observedMatches: number;
  sources: string[];
}

export interface FootballTrendPoint {
  key: string;
  timestamp: number;
  opponent: string;
  values: Record<string, number | null>;
  sources: Record<string, string>;
  minutes: number | null;
  minutesSource: "hub" | "veo" | null;
}

/** Shorter stints turn one action into a wild rate, so they are left out. */
export const PER90_MIN_MINUTES = 15;

export function per90(value: number | null, minutes: number | null): number | null {
  return value == null || minutes == null || minutes < PER90_MIN_MINUTES ? null : (value * 90) / minutes;
}

export interface FootballTrendGroup {
  key: string;
  title: string;
  unit: "actions" | "metres";
  metrics: FootballTrendMetric[];
  hasData: boolean;
}

const GROUPS = [
  { key: "attacking", title: "Goals, assists and dribbles", unit: "actions", metrics: [
    ["goals", "Goals"], ["assists", "Assists"], ["dribbles", "Dribbles"],
  ] },
  { key: "attempts", title: "Attempts inside the box", unit: "actions", metrics: [["insideBox", "Attempts inside box"]] },
  { key: "passing", title: "Passing involvement", unit: "actions", metrics: [
    ["attempted", "Attempted passes"], ["completed", "Completed passes"],
  ] },
  { key: "forward", title: "Forward passing", unit: "actions", metrics: [
    ["forwardAttempts", "Attempted forward passes"], ["forward", "Completed forward passes"],
    ["progressiveCompleted", "Progressive passes"],
  ] },
  { key: "penetration", title: "Final-third passing", unit: "actions", metrics: [
    ["finalThirdEntries", "Completed entries into final third"], ["withinFinalThird", "Completed passes within final third"],
  ] },
  { key: "defending", title: "Tackles, recoveries and interceptions", unit: "actions", metrics: [
    ["tackles", "Tackles"], ["looseRecoveries", "Loose-ball recoveries"], ["interceptions", "Interceptions"],
  ] },
  { key: "duels", title: "Duel involvements", unit: "actions", metrics: [["duels", "Duel involvements"]] },
  { key: "direction", title: "Sideways and backward passing", unit: "actions", metrics: [
    ["sideways", "Sideways passes"], ["backward", "Backward passes"],
  ] },
  { key: "distance", title: "Pass distance", unit: "metres", metrics: [
    ["averageLengthMetres", "Average pass length"], ["averageEntryLengthMetres", "Average final-third entry length"],
  ] },
] as const;

/** Only explicit calendar dates establish match chronology. Never put an
 * unknown date at the beginning/end and imply it happened there. */
function dateTimestamp(date: string | null): number | null {
  const parts = date?.match(/^(\d{4})[-/](\d{2})[-/](\d{2})(?:$|T|\s)/);
  if (!parts) return null;
  const [, y, m, d] = parts.map(Number);
  const timestamp = Date.UTC(y, m - 1, d);
  const parsed = new Date(timestamp);
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d ? timestamp : null;
}

export function buildFootballSeasonTrends(player: FootballSeasonPlayer) {
  const dated: FootballTrendPoint[] = [];
  let undatedMatches = 0;
  const keys = GROUPS.flatMap(g => g.metrics.map(([key]) => key));
  for (const match of player.matches) {
    const timestamp = dateTimestamp(match.date);
    if (timestamp == null) { undatedMatches++; continue; }
    const byKey = new Map(match.metrics.map(m => [m.key, m]));
    const values: FootballTrendPoint["values"] = {};
    const sources: FootballTrendPoint["sources"] = {};
    for (const key of keys) {
      const metric = byKey.get(key);
      values[key] = metric?.value != null && Number.isFinite(metric.value) && metric.value >= 0 ? metric.value : null;
      sources[key] = metric?.source || "Not recorded";
    }
    dated.push({ key: match.key, timestamp, opponent: match.opponent || "Opponent unknown", values, sources,
      minutes: match.minutes ?? null, minutesSource: match.minutesSource ?? null });
  }
  dated.sort((a, b) => a.timestamp - b.timestamp || a.key.localeCompare(b.key));
  const labels = new Map(player.metrics.map(m => [m.key, m.label]));
  const groups: FootballTrendGroup[] = GROUPS.map(group => {
    const metrics = group.metrics.map(([key, label]) => {
      const observed = dated.filter(m => m.values[key] != null);
      return { key, label: labels.get(key) || label, observedMatches: observed.length,
        sources: [...new Set(observed.map(m => m.sources[key]))] };
    });
    return { key: group.key, title: group.title, unit: group.unit, metrics,
      hasData: metrics.some(m => m.observedMatches > 0) };
  });
  return { points: dated, groups, undatedMatches };
}
