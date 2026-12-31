import { canonicalGpsMatchSplit } from "./gpsPeriods";

const ADDITIVE_FIELDS = [
  "minsPlayed", "distanceKm", "sprintDistanceM", "powerPlays", "energyKcal", "impacts", "hrLoad",
  "timeInRedZoneMin", "playerLoad", "distanceZone1Km", "distanceZone2Km", "distanceZone3Km",
  "distanceZone4Km", "distanceZone5Km", "accelCount34", "accelCountOver4", "decelCount34", "decelCountOver4",
];
const PEAK_FIELDS = ["topSpeedMs", "hrMaxBpm", "maxDecelerationMss", "maxAccelerationMss"];
const WEIGHTED_FIELDS = ["powerScoreWkg", "workRatio"];

/**
 * When a player has halves or thirds, their match total is built from those
 * periods (plus extra time) and the exported all/game row is discarded, so only
 * the periods need trimming in Catapult. Players with no periods keep all/game.
 * Returns the derived "game" row followed by the untouched period rows.
 */
export function matchPeriodRows<T extends { playerName: string; splitName?: string | null }>(rows: readonly T[]): T[] {
  const players = new Map<string, T[]>();
  for (const row of rows) {
    const name = row.playerName.trim();
    players.set(name, [...(players.get(name) ?? []), row]);
  }
  return [...players.entries()].flatMap(([name, group]) => {
    const periods = group.filter(r => canonicalGpsMatchSplit(r.splitName) !== "game");
    if (!periods.length) return group;
    const splits = periods.map(r => canonicalGpsMatchSplit(r.splitName));
    if (new Set(splits).size !== splits.length) throw new Error(`${name}: the same match period appears twice`);
    if (splits.some(s => s?.endsWith(".half")) && splits.some(s => s?.endsWith(".third"))) {
      throw new Error(`${name}: has both halves and thirds — keep one or the other`);
    }
    const game = group.find(r => canonicalGpsMatchSplit(r.splitName) === "game");
    const read = (row: T, field: string): number | null => {
      const v = (row as Record<string, unknown>)[field];
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    };
    const present = (field: string) => periods.map(r => read(r, field)).filter((v): v is number => v != null);
    const total: Record<string, unknown> = { ...periods[0], splitName: "game" };
    for (const field of ADDITIVE_FIELDS) {
      const values = present(field);
      total[field] = values.length ? values.reduce((a, b) => a + b, 0) : null;
    }
    // Some hand-kept sheets only record minutes against the whole game.
    if (total.minsPlayed == null && game) total.minsPlayed = read(game, "minsPlayed");
    for (const field of PEAK_FIELDS) {
      const values = present(field);
      total[field] = values.length ? values.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)) : null;
    }
    for (const field of WEIGHTED_FIELDS) {
      let sum = 0, weight = 0;
      for (const r of periods) {
        const v = read(r, field), mins = read(r, "minsPlayed");
        if (v != null && mins != null && mins > 0) { sum += v * mins; weight += mins; }
      }
      total[field] = weight > 0 ? sum / weight : null;
    }
    const km = total.distanceKm as number | null, mins = total.minsPlayed as number | null;
    total.distancePerMinMm = km != null && mins != null && mins > 0 ? (km * 1000) / mins : null;
    return [total as T, ...periods];
  });
}

