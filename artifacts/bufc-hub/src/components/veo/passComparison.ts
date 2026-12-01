export type HomeAway = "Home" | "Away" | null | undefined;

/** Share of a pair for bar widths. Missing/invalid values and equal zeros never draw a misleading share. */
export function pairShare(left: number | null | undefined, right: number | null | undefined): { left: number; right: number; bothZero: boolean } | null {
  if (left == null || right == null || !Number.isFinite(left) || !Number.isFinite(right) || left < 0 || right < 0) return null;
  const t = left + right;
  if (t === 0) return { left: 0, right: 0, bothZero: true };
  return { left: (left / t) * 100, right: (right / t) * 100, bothZero: false };
}

/** Resolve orientation. Own is home -> own left. Own away -> opponent left. Unknown -> own left but flagged unverified. */
export function resolveOrientation(homeAway: HomeAway): { ownLeft: boolean; verified: boolean } {
  if (homeAway === "Home") return { ownLeft: true, verified: true };
  if (homeAway === "Away") return { ownLeft: false, verified: true };
  return { ownLeft: true, verified: false };
}

export const fmtPct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—");

type ProgCounts = { completedLocated: number; progressiveCompleted?: number | null; progressiveGainMetres?: number | null };

/** Progressive completed count; null (dash) when field missing or no completed pass was located. */
export function progressiveValue(c: ProgCounts): number | null {
  if (c.completedLocated <= 0 || c.progressiveCompleted == null || !Number.isFinite(c.progressiveCompleted)) return null;
  return c.progressiveCompleted;
}

/** Average forward pitch-axis gain per progressive pass; null when count is null/zero or gain missing. */
export function progressiveAvgGain(c: ProgCounts): number | null {
  const n = progressiveValue(c);
  if (n == null || n === 0 || c.progressiveGainMetres == null || !Number.isFinite(c.progressiveGainMetres)) return null;
  return c.progressiveGainMetres / n;
}

export const PROGRESSIVE_THRESHOLDS = "more than 20 m from the defensive third, 15 m from the middle third, 10 m from the attacking third";

export const PROGRESSIVE_SHOWS = `Progressive passes are completed forward passes (same ±22° sideways tolerance) whose forward gain along the pitch length is strictly ${PROGRESSIVE_THRESHOLDS}, judged by the third the pass starts in. Gain is the straight-up-the-pitch advance on nominal 105 m coordinates, not the event distance or diagonal length.`;

export const PROGRESSIVE_CAUTION = "Progressive means ground gained, not a line broken or a chance created; neither can be proven from this feed. Thresholds depend on the nominal pitch, not the real ground size. A dash means the progressive figure is unavailable or no completed pass was located, never zero.";
