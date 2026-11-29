import type { MatchResearchPlayer } from "@workspace/api-client-react";

export interface RecentResearchRow {
  name: string;
  shirts: Set<string>;
  named: number;
  apps: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  appKnown: number;
  startKnown: number;
  minutesKnown: number;
  goalsKnown: number;
  assistsKnown: number;
  borrowed: boolean;
  per: Record<string, MatchResearchPlayer>;
}

export type RecentSortKey = "name" | "named" | "apps" | "starts" | "minutes" | "goals" | "assists" | `game:${string}`;
export interface RecentSort { key: RecentSortKey; direction: "asc" | "desc" }
export const DEFAULT_RECENT_SORT: RecentSort = { key: "goals", direction: "desc" };

/** Missing evidence stays last in both directions; a recorded zero is sortable. */
function compareValue(a: number | string | null, b: number | string | null, direction: RecentSort["direction"]) {
  if (a == null || b == null) return a == null ? b == null ? 0 : 1 : -1;
  const comparison = typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" });
  return direction === "asc" ? comparison : -comparison;
}

function value(row: RecentResearchRow, key: RecentSortKey): number | string | null {
  switch (key) {
    case "name": return row.name;
    case "named": return row.named || null;
    case "apps": return row.appKnown ? row.apps : null;
    case "starts": return row.startKnown ? row.starts : null;
    case "minutes": return row.minutesKnown ? row.minutes : null;
    case "goals": return row.goalsKnown ? row.goals : null;
    case "assists": return row.assistsKnown ? row.assists : null;
    default: return null;
  }
}

export function compareRecentResearchRows(a: RecentResearchRow, b: RecentResearchRow, sort: RecentSort, supportsMinutes: boolean) {
  if (sort.key.startsWith("game:")) {
    const id = sort.key.slice(5);
    const metrics = (p: MatchResearchPlayer | undefined): (number | null)[] => [
      ...(supportsMinutes ? [p?.minutesPlayed ?? null] : []),
      p?.appearance == null ? null : Number(p.appearance),
      p?.goals ?? null,
      p?.assists ?? null,
    ];
    const left = metrics(a.per[id]), right = metrics(b.per[id]);
    for (let i = 0; i < left.length; i++) {
      const comparison = compareValue(left[i], right[i], sort.direction);
      if (comparison) return comparison;
    }
  } else {
    const comparison = compareValue(value(a, sort.key), value(b, sort.key), sort.direction);
    if (comparison) return comparison;
    if (sort.key !== "name") {
      const apps = compareValue(value(a, "apps"), value(b, "apps"), "desc");
      if (apps) return apps;
    }
  }
  return a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" });
}
