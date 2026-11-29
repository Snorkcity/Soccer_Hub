/**
 * Transparent relative-pressure heuristic, NOT xG or a scoring probability.
 * Coordinates are team-relative: x=0 is the attacking goal, z=.5 its centre.
 * Geometry uses a reference 105 x 68 m pitch; actual pitch dimensions are unknown.
 */
export interface PressureEvent {
  period: number;
  seconds: number;
  own: boolean | null;
  type: string;
  x: number | null;
  z: number | null;
  endX?: number | null;
  endZ?: number | null;
  successful?: boolean;
}
export interface PressurePeriod { id: number; start: number; duration: number }
export const PRESSURE_VERSION = "location-pressure-v1";
/** A display guard against 100% shares based on a negligible amount of activity; not statistical confidence. */
export const PRESSURE_SHARE_FLOOR = 20;
export function shotLocationThreat(x: number | null, z: number | null): number | null {
  if (x == null || z == null || !Number.isFinite(x) || !Number.isFinite(z) || x < 0 || x > 1 || z < 0 || z > 1) return null;
  const forward = x * 105;
  const lateral = (z - .5) * 68;
  const distance = Math.hypot(forward, lateral);
  const angle = Math.atan2(7.32 * forward, forward ** 2 + lateral ** 2 - 3.66 ** 2);
  return Math.max(0, Math.min(100, 100 * Math.exp(-distance / 24) * Math.min(1, angle / (Math.PI / 3))));
}
const inBox = (x: number | null | undefined, z: number | null | undefined) =>
  x != null && z != null && x >= 0 && x * 105 <= 16.5 && Math.abs(z - .5) * 68 <= 20.16;

export function computeAttackingPressure(input: {
  events: readonly PressureEvent[];
  periods: readonly PressurePeriod[];
  source: "rich" | "classic";
  warning?: string;
}) {
  const events = [...input.events].filter(e => {
    const p = input.periods.find(p => p.id === e.period);
    return p && Number.isFinite(e.seconds) && e.seconds >= 0 && e.seconds <= p.duration * 60 + 1;
  })
    .sort((a, b) => a.period - b.period || a.seconds - b.seconds);
  const coverage = { shotsUs: 0, shotsThem: 0, locatedUs: 0, locatedThem: 0 };
  const contributions: { min: number; w: number; own: boolean; periodId: number; reason: string }[] = [];
  const goals: { min: number; own: boolean; periodId: number }[] = [];
  let peak: typeof contributions[number] | null = null;
  let last: PressureEvent | null = null;
  let started = 0;
  const flush = () => { if (peak) contributions.push(peak); peak = null; };
  const nearbyShot = (e: PressureEvent) => events.some(s => s.period === e.period && s.own === e.own
    && s.type === "shot" && Math.abs(s.seconds - e.seconds) <= 12);
  for (const e of events) {
    const period = input.periods.find(p => p.id === e.period);
    if (!period || e.seconds > period.duration * 60 + 1) continue;
    const min = period.start + Math.min(e.seconds / 60, period.duration);
    const restart = ["corner", "free", "penalty", "throw", "kickoff", "goalkick", "out"].includes(e.type);
    if (!last || e.period !== last.period || e.own !== last.own || restart
      || e.seconds - last.seconds > 20 || e.seconds - started > 45) {
      flush(); started = e.seconds;
    }
    last = e;
    if (e.own == null) { flush(); continue; }
    let weight = 0;
    let reason = "";
    if (e.type === "goal") {
      goals.push({ min, own: e.own, periodId: e.period });
      // A goal's coordinates may be the ball's destination, not the shot origin.
      // Never boost a shot because it scored. An unpaired goal is missing shot evidence.
      if (!nearbyShot(e)) { weight = 7; reason = "Goal event without a paired shot: location unknown"; }
    } else if (e.type === "shot") {
      const value = shotLocationThreat(e.x, e.z);
      if (e.own) { coverage.shotsUs++; if (value != null) coverage.locatedUs++; }
      else { coverage.shotsThem++; if (value != null) coverage.locatedThem++; }
      weight = value ?? 7;
      reason = value == null ? "Shot-labelled event: location unknown" : "Shot-labelled event: distance and goal angle";
    } else if (e.type === "penalty") {
      weight = 60; reason = "Penalty kick";
    } else if (e.type === "corner") {
      weight = 3; reason = "Corner restart";
    } else if (e.type === "free") {
      weight = Math.min(10, (shotLocationThreat(e.x, e.z) ?? 4) * .12);
      reason = "Free kick: location-weighted restart";
    } else if (input.source === "rich" && ["pass", "carry"].includes(e.type) && e.successful
      && inBox(e.endX, e.endZ)) {
      const entry = e.x != null && e.z != null && !inBox(e.x, e.z);
      weight = Math.min(entry ? 12 : 2, (shotLocationThreat(e.endX ?? null, e.endZ ?? null) ?? 0) * .2);
      reason = entry ? "Successful action into the penalty area" : "Successful action within the penalty area";
    }
    // Ordinary passing, possession, throw-ins and midfield touches earn no points.
    if (weight > 0 && (!peak || weight > peak.w)) peak = { min, w: weight, own: e.own, periodId: e.period, reason };
    // Some feeds timestamp the goal immediately before its shot. Keep that
    // paired action together across a minute boundary, rather than adding a restart.
    const shotJustAfterGoal = e.type === "goal" && events.some(s => s.period === e.period && s.own === e.own
      && s.type === "shot" && s.seconds >= e.seconds && s.seconds - e.seconds <= 12);
    if (e.type === "goal" && !shotJustAfterGoal || e.type === "out" || (e.type === "pass" && !e.successful)) flush();
  }
  flush();
  const peaks: typeof contributions = [];
  const rows: { min: number; us: number; them: number; ownThreat: number; opponentThreat: number; periodId: number }[] = [];
  for (const p of input.periods) {
    const bins = Array.from({ length: Math.ceil(p.duration) }, (_, i) => ({ us: 0, them: 0, min: p.start + i }));
    for (const own of [true, false]) {
      for (let i = 0; i < bins.length; i++) {
        const candidates = contributions.filter(e => e.periodId === p.id && e.own === own
          && Math.min(bins.length - 1, Math.floor(e.min - p.start + 1e-7)) === i);
        const best = candidates.sort((a, b) => b.w - a.w)[0];
        if (best) { bins[i][own ? "us" : "them"] = best.w; peaks.push(best); }
      }
    }
    for (let i = 0; i < bins.length; i++) {
      const window = bins.slice(Math.max(0, i - 2), i + 1);
      const us = window.reduce((sum, b) => sum + b.us, 0) / window.length;
      const them = window.reduce((sum, b) => sum + b.them, 0) / window.length;
      rows.push({ min: bins[i].min, us: Math.max(0, us - them), them: Math.min(0, us - them),
        ownThreat: us, opponentThreat: them, periodId: p.id });
    }
  }
  const shots = coverage.shotsUs + coverage.shotsThem;
  const located = coverage.locatedUs + coverage.locatedThem;
  const mode: "rich" | "classic-located" | "event-only" | "unavailable" = events.some(e => e.own != null) && input.periods.length
    ? input.source === "rich" ? "rich" : located ? "classic-located" : "event-only" : "unavailable";
  return {
    version: PRESSURE_VERSION,
    mode,
    windowMinutes: 3,
    coverage,
    note: `${input.source === "rich" ? "Rich timed events" : "Basic event fallback"}; located shot labels: ${coverage.locatedUs}/${coverage.shotsUs} us, ${coverage.locatedThem}/${coverage.shotsThem} opponent. `
      + (located < shots ? "Unknown shot locations receive a cautious fixed weight. " : "")
      + "Unpaired goals use the unknown-shot weight, never goal-destination geometry. An uncalibrated pressure estimate, not xG or chance of scoring. Passing volume alone scores nothing. Shares below 20 pressure units are omitted; a share describes the balance, not the amount of threat. "
      + (input.warning ?? ""),
    totals: { us: peaks.filter(p => p.own).reduce((s, p) => s + p.w, 0), them: peaks.filter(p => !p.own).reduce((s, p) => s + p.w, 0) },
    contributions: peaks,
    goals,
    rows: events.some(e => e.own != null) ? rows : [],
  };
}
