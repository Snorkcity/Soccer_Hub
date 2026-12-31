/**
 * The one number that matters most for each playing role, compared only with
 * the squad's own data (never an outside benchmark).
 */
export interface RoleFocus {
  group: string; plural: string; metric: "dpm" | "hsm" | "vhs"; label: string;
}

export function roleFocus(position: string | null | undefined, role: string | null | undefined): RoleFocus | null {
  const is = (group: string, plural: string, metric: RoleFocus["metric"]): RoleFocus => ({
    group, plural, metric,
    label: metric === "dpm" ? "metres per minute" : metric === "hsm" ? "high-speed running" : "very high-speed running",
  });
  switch (role) {
    case "CB": return is("Centre-back", "centre-backs", "hsm");
    case "FB": return is("Full-back", "full-backs", "hsm");
    case "Winger": return is("Winger", "wingers", "vhs");
    case "9": return is("Striker", "strikers", "vhs");
    case "DM": case "AM": case "B2B": return is("Midfielder", "midfielders", "dpm");
  }
  // No specific role saved: fall back to the broad position.
  if (position === "Defender") return is("Defender", "defenders", "hsm");
  if (position === "Midfielder") return is("Midfielder", "midfielders", "dpm");
  if (position === "Forward") return is("Forward", "forwards", "vhs");
  return null;
}

export interface RoleSample { player: string; group: string; current: boolean; rate: number }

const MIN_HISTORY = 3; // earlier role performances needed for a season average
const ABOVE_PCT = 5;
/** A handful of sprint metres is noise, not a standout, even if it leads the group. */
export const MIN_VHS_METRES = 50;

/**
 * Says something only when the player's rate is clearly above the season
 * average for the role, or is the best of that role in this match.
 */
export function roleStandout(focus: RoleFocus, mine: RoleSample, samples: readonly RoleSample[]):
  { abovePct: number | null; average: number | null; topOf: number | null } | null {
  const group = samples.filter(s => s.group === focus.group);
  const history = group.filter(s => !s.current);
  const average = history.length >= MIN_HISTORY ? history.reduce((a, s) => a + s.rate, 0) / history.length : null;
  const diff = average ? (mine.rate / average - 1) * 100 : null;
  const today = group.filter(s => s.current);
  // Leading a small group is not a standout if it is still under the usual level.
  const topOf = today.length >= 2 && mine.rate > 0 && (average == null || mine.rate >= average) && today.every(s => s.rate <= mine.rate) ? today.length : null;
  const abovePct = diff != null && diff >= ABOVE_PCT ? diff : null;
  if (abovePct == null && topOf == null) return null;
  return { abovePct, average: abovePct == null ? null : average, topOf };
}
