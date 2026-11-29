import type { PlayerSourceMetric, SelectedPlayerStatistics } from "@workspace/api-client-react";

export type PlayerStatsSortKey = "playerName" | PlayerSourceMetric["key"];
export type PlayerStatsSort = { key: PlayerStatsSortKey; direction: "asc" | "desc" };

/** Sort actual selected values, never their formatted text or their source badge. */
export function compareSelectedPlayerStats(
  a: SelectedPlayerStatistics,
  b: SelectedPlayerStatistics,
  sort: PlayerStatsSort,
): number {
  const names = () => a.playerName.localeCompare(b.playerName, "en", { numeric: true, sensitivity: "base" });
  if (sort.key === "playerName") return names() * (sort.direction === "asc" ? 1 : -1);
  const value = (p: SelectedPlayerStatistics) => {
    const m = p.metrics.find((metric) => metric.key === sort.key);
    return m?.source !== "missing" && typeof m?.value === "number" && Number.isFinite(m.value) ? m.value : null;
  };
  const av = value(a), bv = value(b);
  // Unknowns always follow known values, including genuine zeroes.
  if (av == null || bv == null) return av == null && bv == null ? names() : av == null ? 1 : -1;
  return (av - bv) * (sort.direction === "asc" ? 1 : -1) || names();
}
