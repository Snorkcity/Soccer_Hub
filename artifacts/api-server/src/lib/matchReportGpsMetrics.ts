import type { MatchReportGpsMetric, MatchReportGpsPlayer } from "@workspace/api-zod";

const measurement = (v: unknown): number | null => {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Both bands must be measured; a missing band is not an observed zero. */
const effortCount = (a: unknown, b: unknown) => {
  const x = measurement(a), y = measurement(b);
  return x != null && y != null ? x + y : null;
};

export function matchReportGpsPlayer(row: {
  name: string; minsPlayed: unknown; distanceKm: unknown; sprintDistanceM: unknown;
  distanceZone5Km: unknown; topSpeedMs: unknown;
  accelCount34: unknown; accelCountOver4: unknown;
  decelCount34: unknown; decelCountOver4: unknown;
}, position: string | null): MatchReportGpsPlayer {
  const mins = measurement(row.minsPlayed), distanceKm = measurement(row.distanceKm);
  const vhs = measurement(row.distanceZone5Km), speed = measurement(row.topSpeedMs);
  return {
    name: row.name, position, mins, distanceKm,
    mPerMin: mins != null && mins > 0 && distanceKm != null ? distanceKm * 1000 / mins : null,
    sprintDistanceM: measurement(row.sprintDistanceM),
    veryHighSpeedM: vhs == null ? null : vhs * 1000,
    topSpeedKmh: speed == null ? null : speed * 3.6,
    accelerations: effortCount(row.accelCount34, row.accelCountOver4),
    decelerations: effortCount(row.decelCount34, row.decelCountOver4),
  };
}

/** Own-team tracked-player evidence only, not an estimate for untracked players. */
export function matchReportGpsHighlights(players: MatchReportGpsPlayer[]): MatchReportGpsMetric[] {
  const definitions = [
    ["distance", "Team distance", "distanceKm", "km", 1, "sum", "Sum of tracked players' distance."],
    ["mPerMin", "Distance per minute", "mPerMin", "m/min", 1, "weighted", "Metres ÷ playing minutes, weighted by minutes; only players with distance and positive minutes."],
    ["hsm", "High-speed metres", "sprintDistanceM", "m", 0, "sum", "HSM above 18 km/h, from Catapult sprint distance."],
    ["vhs", "Very-high-speed metres", "veryHighSpeedM", "m", 0, "sum", "Above 25 km/h, from Catapult zone 5 distance."],
    ["topSpeed", "Top speed", "topSpeedKmh", "km/h", 1, "max", "Fastest recorded player speed, not a sum or average."],
    ["accelerations", "Accelerations", "accelerations", "efforts", 0, "sum", "Above 3 m/s²; both the 3–4 and >4 bands must be recorded."],
    ["decelerations", "Decelerations", "decelerations", "efforts", 0, "sum", "Above 3 m/s² in magnitude; both the 3–4 and >4 bands must be recorded."],
  ] as const;
  return definitions.map(([key, label, field, unit, decimals, aggregation, detail]) => {
    const measured = aggregation === "weighted"
      ? players.filter(p => p.distanceKm != null && Number.isFinite(p.distanceKm)
        && p.mins != null && Number.isFinite(p.mins) && p.mins > 0)
      : players;
    const values = measured.map(p => p[field]).filter((v): v is number => v != null && Number.isFinite(v));
    const weighted = aggregation === "weighted" && measured.length
      ? measured.reduce((s, p) => s + p.distanceKm! * 1000, 0) / measured.reduce((s, p) => s + p.mins!, 0)
      : null;
    return {
      key, label, unit, decimals, playerField: field, measuredPlayers: values.length, detail,
      value: !values.length ? null : aggregation === "weighted" ? weighted
        : aggregation === "max" ? Math.max(...values) : values.reduce((sum, v) => sum + v, 0),
    };
  });
}
