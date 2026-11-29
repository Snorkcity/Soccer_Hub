import { computeAttackingPressure, matchTimingForLeague, veoPeriodStartMinute, type PressureEvent } from "@workspace/api-zod";

const num = (v: unknown) => (typeof v !== "number" && typeof v !== "string")
  || typeof v === "string" && !v.trim() || !Number.isFinite(Number(v)) ? null : Number(v);
const coord = (v: unknown) => { const n = num(v); return n != null && n >= 0 && n <= 1 ? n : null; };
const kind = (v: unknown) => {
  const s = String(v ?? "").toLowerCase().replace(/^football/, "").replace(/[^a-z]/g, "");
  return ({ goal: "goal", shot: "shot", penaltykick: "penalty", cornerkick: "corner",
    freekick: "free", throwin: "throw", kickoff: "kickoff", goalkick: "goalkick",
    outofplay: "out", pass: "pass", cross: "pass", carry: "carry", dribble: "carry", dribbletarget: "carry" } as Record<string, string>)[s] ?? "touch";
};
function attrs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  return Object.fromEntries((Array.isArray(raw) ? raw : []).filter(v => v && typeof v === "object")
    .map(v => [String(v.label ?? v.name ?? v.key ?? ""), v.value ?? v.val ?? v.content]));
}

/** Select one event feed, never add classic and rich observations together. */
export function buildVeoAttackingPressure(classic: unknown, rawPeriods: unknown, leagueName?: string | null,
  rich?: { status: string | null; matchEvents: unknown } | null) {
  const timing = matchTimingForLeague(leagueName);
  const periods = (Array.isArray(rawPeriods) ? rawPeriods : []) as { duration?: unknown; timeframe?: unknown; own_side?: unknown }[];
  const durations = periods.map(p => {
    const seconds = num(p.duration);
    if (seconds != null && seconds > 0) return seconds / 60;
    const frame = Array.isArray(p.timeframe) ? p.timeframe : [];
    const start = num(frame[0]), end = num(frame[1]);
    return start != null && end != null && end > start ? (end - start) / 60 : null;
  });
  const knownPeriods = periods.flatMap((p, i) => durations.slice(0, i + 1).every(d => d != null) ? [{
    id: i + 1, start: veoPeriodStartMinute(i, durations.map(d => d ?? 0), timing),
    duration: periods.length >= 4 ? Math.min(durations[i]!, i < 2 ? timing.halfMinutes : 15) : durations[i]!,
  }] : []);
  const richObject = rich?.matchEvents as { events?: unknown } | null;
  const richRows = rich?.status === "complete" && Array.isArray(richObject?.events) ? richObject.events : null;
  const useRich = !!richRows?.some(e => e && typeof e === "object" && "eventType" in e);
  const source = useRich ? richRows! : Array.isArray(classic) ? classic : [];
  let omitted = 0;
  const events: PressureEvent[] = [];
  for (const row of source) {
    if (!row || typeof row !== "object") { omitted++; continue; }
    const r = row as Record<string, unknown>;
    const id = num(useRich ? r.periodId : r.period_id);
    const period = id != null && Number.isInteger(id) ? knownPeriods.find(p => p.id === id) : null;
    if (!period) { omitted++; continue; }
    let ms = num(useRich ? r.periodTimeMs : r.period_time_ms);
    if (ms == null) {
      const video = num(useRich ? r.videoTimeMs : r.video_time_ms);
      const frame = periods[id! - 1].timeframe;
      if (video != null && Array.isArray(frame) && num(frame[0]) != null && num(frame[1]) != null
        && video / 1000 >= Number(frame[0]) && video / 1000 <= Number(frame[1])) ms = video - Number(frame[0]) * 1000;
    }
    if (ms == null || ms < 0 || ms / 1000 > period.duration * 60 + 1) { omitted++; continue; }
    const team = String(r.team ?? "").trim().toLowerCase();
    const own = team === "own" ? true : team === "opponent" || team === "opp" ? false : null;
    const a = attrs(r.attributes);
    let x = coord(r.x), z = coord(r.z);
    let endX = useRich ? coord(a.receiver_x ?? a.end_x) : null;
    let endZ = useRich ? coord(a.receiver_z ?? a.end_z) : null;
    // Persisted MES and classic shot coordinates match: both are pitch-relative.
    // Normalise BOTH the action and receiver using the saved period direction.
    const side = periods[id! - 1].own_side;
    if (own == null || (side !== "left" && side !== "right")) { x = null; z = null; endX = null; endZ = null; }
    else if ((own && side === "left") || (!own && side === "right")) {
      x = x == null ? null : 1 - x; z = z == null ? null : 1 - z;
      endX = endX == null ? null : 1 - endX; endZ = endZ == null ? null : 1 - endZ;
    }
    events.push({ period: id!, seconds: ms / 1000, own, type: kind(useRich ? r.eventType : r.event_type),
      x, z, successful: String(r.outcome) === "1",
      endX, endZ });
  }
  return computeAttackingPressure({ events, periods: knownPeriods, source: useRich ? "rich" : "classic",
    warning: `${omitted ? `${omitted} events excluded because timing was missing or outside saved periods. ` : ""}${knownPeriods.length < periods.length ? "Period timing is incomplete. " : ""}Wide shot labels are downweighted, not reclassified as crosses; check disputed events on video.` });
}
