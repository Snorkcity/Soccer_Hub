import type { VeoReportBadge, VeoReportOverview } from "@workspace/api-zod";
import type { Analytics2Bundle, MesEventRow } from "./veo";
import { parseAnalytics2Bundle } from "./veoAnalytics2Parser";
import type { VeoPassProgression } from "@workspace/api-zod";
import type { ParsedPlayer } from "./veoAnalytics2Parser";
import type { FootballFacts } from "./footballReportFacts";
import { attachFootballBadgeEvidence } from "./footballBadgeEvidence";

const finite = (v: unknown): number | null => {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const coord = (v: unknown) => { const n = finite(v); return n != null && n >= 0 && n <= 1 ? n : null; };
const type = (e: MesEventRow) => String(e.eventType ?? "").replace(/^Football/i, "").toLowerCase();
const attributes = (e: MesEventRow): Record<string, unknown> => Array.isArray(e.attributes)
  ? Object.fromEntries(e.attributes.map(a => [a.label ?? a.name ?? a.key, a.value ?? a.val ?? a.content]))
  : e.attributes && typeof e.attributes === "object" ? e.attributes as Record<string, unknown> : {};

/** Remove only exactly identified scoring-shot duplicates of separately kept
 * goal events in this report's classic timeline. Legacy feeds stay untouched. */
export function reportEventsWithoutScoringShotDuplicates(
  classic: unknown[],
  source: { status: string; raw: Analytics2Bundle | null } | undefined,
): unknown[] {
  const feed = source?.raw?.matchEvents as { events?: MesEventRow[] } | undefined;
  if (source?.status !== "complete" || !Array.isArray(feed?.events) || !feed.events.some(e => type(e) === "pass")) return classic;
  const scoring = feed.events.filter(e => type(e) === "shot" &&
    (String(e.outcome) === "1" || String(attributes(e).outcome).toLowerCase() === "goal"));
  const rows = classic as Array<{ id?: string; team?: string; event_type?: string; period_id?: number; period_time_ms?: number }>;
  return rows.filter(e => e.event_type !== "FootballShot" || !scoring.some(s =>
    s.team === e.team
    && rows.filter(g => g.event_type === "FootballGoal" && g.team === s.team).length >= scoring.filter(g => g.team === s.team).length
    && ((e.id != null && e.id === s.id) || (e.period_id != null && e.period_time_ms != null
      && e.period_id === s.periodId && e.period_time_ms === s.periodTimeMs))));
}

/** Summary badges stay distinct from event evidence; no official records are changed. */
export function buildVeoReportOverview(input: {
  source?: { status: string; raw: Analytics2Bundle | null; teamId: string | null };
  periods: unknown;
  focusClub: string;
  progression: VeoPassProgression;
  officialGoals: number | null;
  possession: { value: number; source: string } | null;
  players?: ParsedPlayer[];
  facts?: FootballFacts;
  veoMatchId?: string;
  opponent?: string;
  identities?: Map<string, { key: string; name: string; linkedIdentity: boolean }>;
}): VeoReportOverview {
  const { source, progression } = input;
  const parsed = source?.raw ? parseAnalytics2Bundle(source.raw, null, {
    focusTeamId: source.teamId, focusTeamName: input.focusClub, opponentTeamName: null,
  }) : null;
  const allPlayers = input.players ?? parsed?.players ?? [];
  const players = allPlayers.filter(p => p.team.side === "own");
  const summary = (key: "goals" | "assists" | "dribbles" | "tackles" | "looseRecoveries" | "interceptions" | "duels") => {
    const values = players.map(p => p.metrics[key]).filter((n): n is number => n != null && Number.isFinite(n));
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };
  const feed = source?.raw?.matchEvents as { events?: MesEventRow[] } | undefined;
  const events = new Map<string, MesEventRow>();
  if (source?.status === "complete" && Array.isArray(feed?.events)) {
    feed.events.forEach((e, i) => { if (e && typeof e === "object") events.set(e.id ? `id:${e.id}` : `row:${i}`, e); });
  }
  const rich = [...events.values()].some(e => type(e) === "pass");
  const own = [...events.values()].filter(e => String(e.team).toLowerCase() === "own");
  const periods = Array.isArray(input.periods) ? input.periods as { own_side?: string }[] : [];
  const located = (e: MesEventRow, opponent = false) => {
    const pid = finite(e.periodId);
    const side = pid != null && Number.isInteger(pid) ? periods[pid - 1]?.own_side : null;
    let x = coord(e.x), z = coord(e.z);
    if (x == null || z == null || (side !== "left" && side !== "right")) return null;
    // Attacking goal normalised to x=0, same as pass progression.
    if ((!opponent && side === "left") || (opponent && side === "right")) { x = 1 - x; z = 1 - z; }
    return { x, z };
  };
  const shots = own.filter(e => type(e) === "shot");
  const isGoal = (e: MesEventRow) => String(e.outcome) === "1" || String(attributes(e).outcome).toLowerCase() === "goal";
  const goalEvents = own.filter(e => type(e) === "goal").length;
  const scoringShots = shots.filter(isGoal).length;
  // Classic feeds can list scoring goals separately from shots. Only the rich
  // event feed is treated as inclusive attempts, and mismatches stay unknown.
  const summaryGoals = summary("goals");
  const explicitShotOutcomes = shots.every(e => e.outcome != null && ["0", "1"].includes(String(e.outcome)));
  const scoringKnown = rich && scoringShots === goalEvents
    && (summaryGoals == null || summaryGoals === scoringShots)
    // A goal-less camera feed cannot establish whole-match 0% conversion
    // when the saved score records goals. Never substitute the Hub numerator.
    && (scoringShots > 0 || input.officialGoals == null || input.officialGoals === 0)
    && (scoringShots > 0 || summaryGoals === 0 || explicitShotOutcomes);
  let inside = 0, outside = 0, goalsInside = 0, goalsOutside = 0, shotsLocated = 0, scoringLocated = 0;
  for (const e of shots) {
    const point = located(e);
    if (!point) continue;
    shotsLocated++;
    const inBox = point.x <= 16.5 / 105 && Math.abs(point.z - .5) <= 40.3 / 68 / 2;
    if (inBox) inside++; else outside++;
    if (isGoal(e)) { scoringLocated++; if (inBox) goalsInside++; else goalsOutside++; }
  }
  const badge = (key: string, label: string, value: number | null, sourceLabel: string, detail = "", total: number | null = null, unit: string | null = null): VeoReportBadge =>
    ({ key, label, value, total, unit, source: value == null ? "Unavailable" : sourceLabel, detail });
  const summaryBadge = (key: Parameters<typeof summary>[0], label: string) =>
    badge(key, label, summary(key), "Veo player summary", "Sum of attributed own-team summary rows; not an official total.");
  const passZones = Array(9).fill(0) as number[];
  let locatedPasses = 0;
  for (const e of own.filter(e => type(e) === "pass" && String(e.outcome) === "1")) {
    const point = located(e);
    if (!point) continue;
    const col = Math.min(2, Math.floor((1 - point.x) * 3));
    const row = Math.min(2, Math.floor((1 - point.z) * 3));
    passZones[row * 3 + col]++;
    locatedPasses++;
  }
  const pc = progression.own;
  const result: VeoReportOverview = {
    available: rich || players.some(p => Object.values(p.metrics).some(v => v != null)),
    attacking: [
      input.officialGoals != null ? badge("goals", "Goals", input.officialGoals, "Hub scoreline", "Confirmed match score; shooting conversion below uses Veo attempts only.") : summaryBadge("goals", "Goals"),
      summaryBadge("assists", "Assists"),
      badge("insideBox", "Attempts inside box", rich && shotsLocated ? inside : null, "Veo located attempts",
        `${shotsLocated}/${shots.length} attempts located; scoring shots included. Nominal 105 × 68 m pitch.`, rich ? shots.length : null),
      summaryBadge("dribbles", "Dribbles"),
    ],
    defending: [summaryBadge("duels", "Duel involvements"), summaryBadge("tackles", "Tackles"),
      summaryBadge("looseRecoveries", "Loose-ball recoveries"), summaryBadge("interceptions", "Interceptions")],
    distribution: [
      badge("completed", "Successful passes", progression.available ? pc.completed : null, "Veo pass events",
        pc.attempted ? `${(100 * pc.completed / pc.attempted).toFixed(1)}% pass accuracy · total passes = attempted.` : "No pass attempts observed.",
        progression.available ? pc.attempted : null),
      badge("forward", "Successful forward passes", pc.completedLocated ? pc.completedForward : null, "Veo located pass events",
        `${pc.located}/${pc.attempted} attempts and ${pc.completedLocated}/${pc.completed} completions classified; sideways ±22° from square.`,
        pc.located ? pc.forward : null),
      badge("possession", "Possession", input.possession?.value ?? null, input.possession?.source ?? "Unavailable",
        "Share of time on the ball, not attacking danger.", null, "%"),
      badge("progressiveCompleted", "Progressive passes",
        pc.completedLocated > 0 ? pc.progressiveCompleted ?? null : null, "Veo located pass events",
        `Completed forward passes gaining >20 m from the defensive third, >15 m from the middle third or >10 m from the attacking third. Starting zone, not player position; nominal 105 m pitch. ${pc.completedLocated}/${pc.completed} completions located. Not proof of a line break.`),
    ],
    conversion: [
      { key: "overall", label: "Overall conversion", attempts: rich ? shots.length : null, goals: scoringKnown ? scoringShots : null },
      { key: "inside", label: "Inside-box conversion", attempts: rich && shotsLocated ? inside : null, goals: scoringKnown && scoringLocated === scoringShots ? goalsInside : null },
      { key: "outside", label: "Outside-box conversion", attempts: rich && shotsLocated ? outside : null, goals: scoringKnown && scoringLocated === scoringShots ? goalsOutside : null },
    ],
    passZones, locatedPasses: rich ? locatedPasses : null, completedPasses: progression.available ? pc.completed : null,
    warning: "Veo summaries and raw event records can disagree. Summary badges and event-based charts retain their own sources and denominators; player rows are never used as the team passing total. Conversion uses scoring shots already included in attempts, never adds goals again. A located attempt is not necessarily a genuine shot; Veo can label crosses as attempts. Passing zones show completed-pass origins, not possession time or receptions.",
  };
  attachFootballBadgeEvidence([...result.attacking, ...result.defending, ...result.distribution], {
    players: allPlayers, veoMatchId: input.veoMatchId ?? "snapshot",
    opponent: input.opponent ?? "Opponent", events: rich ? [...events.values()] : null,
    progression, facts: input.facts, identities: input.identities,
  });
  const box = result.attacking.find(b => b.key === "insideBox")!;
  const inBox = (p: { x: number; z: number }) => p.x <= 16.5 / 105 && Math.abs(p.z - .5) <= 40.3 / 68 / 2;
  const ownBox = shots.filter(e => { const point = located(e); return point != null && inBox(point); });
  const boxPlayers = new Map<string, { key: string; name: string; linkedIdentity: boolean; value: number }>();
  let boxUnassigned = 0;
  for (const e of ownBox) {
    if (e.playerJersey == null || !String(e.playerJersey).trim()) { boxUnassigned++; continue; }
    const jersey = String(Number(e.playerJersey));
    const identity = input.identities?.get(`own:${jersey}`);
    const key = identity?.key ?? `own:match:${input.veoMatchId ?? "snapshot"}:jersey:${jersey}`;
    const p = boxPlayers.get(key) ?? { key, name: identity?.name ?? `Jersey #${jersey}`, linkedIdentity: identity?.linkedIdentity ?? false, value: 0 };
    p.value++; boxPlayers.set(key, p);
  }
  if (box.value != null) box.breakdown = { source: box.source, coverage: box.detail,
    players: [...boxPlayers.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
    unassigned: boxUnassigned, eventTotal: box.value };
  const oppShots = [...events.values()].filter(e => ["opponent", "opp"].includes(String(e.team).toLowerCase()) && type(e) === "shot");
  const oppLocated = oppShots.flatMap(e => { const p = located(e, true); return p ? [p] : []; });
  box.opponent = { name: input.opponent ?? "Opponent",
    value: rich && oppLocated.length ? oppLocated.filter(inBox).length : null, source: "Veo located attempts",
    detail: `${oppLocated.length}/${oppShots.length} opponent attempts located; scoring shots included.` };
  const possession = result.distribution.find(b => b.key === "possession");
  if (possession && input.possession) possession.opponent = { name: input.opponent ?? "Opponent",
    value: 100 - input.possession.value, source: input.possession.source, detail: "Complement of the recorded own-team share (%)." };
  return result;
}
