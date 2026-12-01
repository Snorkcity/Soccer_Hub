import type { VeoPassProgression, VeoPassProgressionCounts, VeoPassProgressionPlayer } from "@workspace/api-zod";
import type { MesEventRow } from "./veo";

const LENGTH = 105, WIDTH = 68, TOLERANCE = 22;
type Side = VeoPassProgressionPlayer["side"];
export interface PassPlayerName { side: Side; jersey: string; name: string }
const number = (value: unknown): number | null => {
  if (value == null || value === "" || typeof value === "boolean") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const coord = (value: unknown) => {
  const n = number(value);
  return n != null && n >= 0 && n <= 1 ? n : null;
};
export const passJersey = (value: unknown): string | null => {
  if (value == null || !String(value).trim()) return null;
  return String(value).trim().replace(/^0+(?=\d)/, "");
};
export const emptyPassProgressionCounts = (): VeoPassProgressionCounts => ({
  attempted: 0, completed: 0, located: 0, completedLocated: 0,
  forward: 0, sideways: 0, backward: 0, completedForward: 0,
  progressiveCompleted: 0, progressiveGainMetres: 0,
  finalThirdEntries: 0, withinFinalThird: 0, averageLengthMetres: null, averageEntryLengthMetres: null,
  providerDistanceCount: 0, estimatedDistanceCount: 0,
});
function attributes(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (Array.isArray(raw)) for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const key = item.label ?? item.name ?? item.key;
    if (typeof key === "string") out[key] = item.value ?? item.val ?? item.content;
  }
  return out;
}

/** Read-only event evidence; never changes official stats or invents pass endpoints. */
export function computeVeoPassProgression(
  source: { status?: string; matchEvents?: unknown } | null | undefined,
  savedPeriods: unknown,
  names: PassPlayerName[] = [],
): VeoPassProgression {
  const feed = source?.matchEvents as { events?: MesEventRow[] } | undefined;
  const isPass = (e: MesEventRow) => /^(football)?pass$/i.test(String(e?.eventType ?? "").replace(/[^a-z]/gi, ""));
  const available = source?.status === "complete" && Array.isArray(feed?.events) && feed.events.some(isPass);
  const result: VeoPassProgression = {
    available, sidewaysToleranceDegrees: TOLERANCE, pitchLengthMetres: LENGTH, pitchWidthMetres: WIDTH,
    own: emptyPassProgressionCounts(), opponent: emptyPassProgressionCounts(), unassigned: emptyPassProgressionCounts(), players: [], finalThirdPasses: [],
    warning: available
      ? "Veo event observations, not official passing totals. Missing endpoints or period directions stay unclassified. Distances use Veo's supplied length where available; other lengths, forward gains and all angles use a nominal 105 × 68 m pitch. Progressive = completed forward pass gaining more than 20/15/10 m from the defensive/middle/attacking starting third. Receiver locations on unsuccessful passes do not prove the intended target. Progression and third entries do not prove a defensive line was broken."
      : "No complete Analytics 2 pass-event feed is available for this recording. Summary-only and classic feeds cannot supply this analysis; nothing is inferred from the next event.",
  };
  if (!available) return result;
  const periods = Array.isArray(savedPeriods) ? savedPeriods as { own_side?: string }[] : [];
  const playerRows = new Map<string, VeoPassProgressionPlayer>();
  const nameFor = (side: Side, jersey: string | null) => {
    const matches = names.filter(p => jersey != null && p.side === side && passJersey(p.jersey) === jersey);
    const uniqueNames = new Set(matches.map(p => p.name));
    return uniqueNames.size === 1 ? matches[0].name : jersey ? `Jersey #${jersey}` : "Unidentified player";
  };
  const sums = new Map<VeoPassProgressionCounts, { length: number; entryLength: number }>();
  const seen = new Map<string, MesEventRow>();
  // Preserve separate events without IDs; a repeated provider ID is one event.
  for (const [i, e] of feed!.events!.entries()) {
    if (e && typeof e === "object") seen.set(e.id ? `id:${e.id}` : `row:${i}`, e);
  }
  for (const e of seen.values()) {
    if (!isPass(e)) continue;
    const team = String(e.team ?? "").trim().toLowerCase();
    const side: Side = team === "own" ? "own" : team === "opp" || team === "opponent" ? "opponent" : "unassigned";
    const jersey = passJersey(e.playerJersey);
    const key = `${side}:${jersey ?? "unknown"}`;
    let player = playerRows.get(key);
    if (!player) {
      player = { key, side, jersey, name: nameFor(side, jersey), counts: emptyPassProgressionCounts() };
      playerRows.set(key, player);
    }
    const complete = String(e.outcome) === "1";
    const a = attributes(e.attributes);
    let x = coord(e.x), z = coord(e.z);
    let endX = coord(a.receiver_x ?? a.end_x), endZ = coord(a.receiver_z ?? a.end_z);
    const pid = number(e.periodId);
    const ownSide = pid != null && Number.isInteger(pid) && pid >= 1 ? periods[pid - 1]?.own_side : undefined;
    const hasDirection = side !== "unassigned" && (ownSide === "left" || ownSide === "right");
    // Same event-coordinate convention as attacking pressure: attacking goal x=0.
    if (hasDirection && ((side === "own" && ownSide === "left") || (side === "opponent" && ownSide === "right"))) {
      x = x == null ? null : 1 - x; z = z == null ? null : 1 - z;
      endX = endX == null ? null : 1 - endX; endZ = endZ == null ? null : 1 - endZ;
    }
    const dx = x != null && endX != null ? (x - endX) * LENGTH : null;
    const dz = z != null && endZ != null ? (endZ - z) * WIDTH : null;
    const geometryLength = hasDirection && dx != null && dz != null ? Math.hypot(dx, dz) : null;
    const located = geometryLength != null && geometryLength > 1e-6;
    const providerLength = number(a.distance);
    // A > diagonal value cannot be a straight ground-plane pass length in metres.
    const hasProviderLength = providerLength != null && providerLength > 0 && providerLength <= Math.hypot(LENGTH, WIDTH);
    const length = hasProviderLength ? providerLength : geometryLength;
    const sideways = located && Math.abs(dx!) <= Math.abs(dz!) * Math.tan(TOLERANCE * Math.PI / 180) + 1e-9;
    const direction = !located ? null : sideways ? "sideways" : dx! > 0 ? "forward" : "backward";
    // A long diagonal's travelled distance is not its gain towards the attacking end.
    // Third boundaries match entry/within-third definitions; the player's role is irrelevant.
    const progressionThreshold = x != null ? (x <= 1 / 3 ? 10 : x <= 2 / 3 ? 15 : 20) : null;
    const progressive = complete && direction === "forward" && progressionThreshold != null
      && dx! > progressionThreshold + 1e-9;
    const entry = located && complete && x! > 1 / 3 && endX! <= 1 / 3;
    const within = located && complete && x! <= 1 / 3 && endX! <= 1 / 3;
    if ((entry || within) && side !== "unassigned") {
      const receiver = passJersey(a.receiver_jersey ?? a.receiverJersey);
      const ms = number(e.periodTimeMs);
      result.finalThirdPasses.push({
        key: e.id ? String(e.id) : `pass:${result.finalThirdPasses.length}`, side,
        passerName: player.name, passerJersey: jersey, receiverName: nameFor(side, receiver), receiverJersey: receiver,
        periodId: pid!, periodSeconds: ms != null && ms >= 0 ? ms / 1000 : null,
        entry: !!entry, lengthMetres: length!, distanceSource: hasProviderLength ? "veo" : "estimated",
      });
    }
    for (const counts of [result[side], player.counts]) {
      const sum = sums.get(counts) ?? { length: 0, entryLength: 0 };
      counts.attempted++;
      if (complete) counts.completed++;
      if (direction) {
        counts.located++;
        counts[direction]++;
        if (complete) counts.completedLocated++;
        if (complete && direction === "forward") counts.completedForward++;
        if (progressive) {
          counts.progressiveCompleted = (counts.progressiveCompleted ?? 0) + 1;
          counts.progressiveGainMetres = (counts.progressiveGainMetres ?? 0) + dx!;
        }
        if (hasProviderLength) counts.providerDistanceCount++;
        else counts.estimatedDistanceCount++;
        sum.length += length!;
      }
      if (entry) { counts.finalThirdEntries++; sum.entryLength += length!; }
      if (within) counts.withinFinalThird++;
      sums.set(counts, sum);
    }
  }
  result.players = [...playerRows.values()];
  for (const [counts, sum] of sums) {
    counts.averageLengthMetres = counts.located ? sum.length / counts.located : null;
    counts.averageEntryLengthMetres = counts.finalThirdEntries ? sum.entryLength / counts.finalThirdEntries : null;
  }
  return result;
}
