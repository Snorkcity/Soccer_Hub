import { and, eq, inArray, isNull, isNotNull } from "drizzle-orm";
import {
  db, goalsTable, gpsSessionsTable, gpsPlayerAliasesTable, playerIdentityLinksTable,
  leaguePlayerStatsTable, leaguesTable, matchesTable, playerStatsTable, seasonsTable,
  veoAnalytics2Table, veoMatchesTable,
} from "@workspace/db";
import { canonicalGpsSplit, goalEntryCompletion } from "@workspace/api-zod";
import { parseAnalytics2Bundle } from "./veoAnalytics2Parser";
import { enrichAnalytics2PlayerIdentities, loadAnalytics2MatchIdentityContext } from "./veoAnalytics2Identity";
import { recordingRoster } from "./veoRecording";
import { squadOfRound } from "../routes/gpsSessions";
import { METRICS, nameKey, revisionOf, selectionRevision, selectPlayerMetrics, type MetricValues } from "./playerStatSelection";
import type { Analytics2Bundle } from "./veo";

type GpsRow = typeof gpsSessionsTable.$inferSelect;
const finite = (v: string | number | null | undefined) =>
  v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
export const gpsGroupKey = (r: Pick<GpsRow, "round" | "sessionDate" | "sessionTitle" | "teamId">) => Buffer.from(JSON.stringify(
  [r.round, r.sessionDate, r.sessionTitle, r.teamId],
)).toString("base64url");

/** Whole-game values win per metric; only disjoint halves/ET are fallback.
 * Unknown splits, duplicate game rows and duplicate canonical players fail closed. */
function gpsValues(rows: GpsRow[]): MetricValues {
  const split = (r: GpsRow) => canonicalGpsSplit(r.tags) ?? canonicalGpsSplit(r.splitName);
  const games = rows.filter(r => split(r) === "game");
  const periods = rows.filter(r => ["1st.half", "2nd.half", "1st.third", "2nd.third", "3rd.third", "extra-time"].includes(split(r) ?? ""));
  if (games.length > 1 || new Set(periods.map(split)).size !== periods.length) return {};
  const read = (field: keyof GpsRow, mode: "sum" | "max" = "sum") => {
    const whole = games.length ? finite(games[0][field] as string | number | null) : null;
    if (whole != null) return whole;
    const values = periods.map(r => finite(r[field] as string | number | null)).filter((n): n is number => n != null);
    if (!values.length) return null;
    return mode === "max" ? Math.max(...values) : values.reduce((a, b) => a + b, 0);
  };
  const distance = read("distanceKm");
  const duration = read("minsPlayed");
  const speed = read("topSpeedMs", "max");
  return {
    distanceMetres: distance == null ? null : distance * 1000,
    topSpeedKmh: speed == null ? null : speed * 3.6,
    avgSpeedKmh: distance != null && duration != null && duration > 0 ? distance * 60 / duration : null,
    sprintDistanceMetres: read("sprintDistanceM"), playerLoad: read("playerLoad"),
    // Wearable recording duration is deliberately NOT playing time.
  };
}

export async function loadPlayerStatSources(leagueId: number, veoId: number) {
  const [scope] = await db.select({
    recording: veoMatchesTable, match: matchesTable, year: seasonsTable.year, league: leaguesTable,
  }).from(veoMatchesTable)
    .innerJoin(leaguesTable, eq(leaguesTable.id, veoMatchesTable.leagueId))
    .leftJoin(matchesTable, eq(matchesTable.id, veoMatchesTable.matchId))
    .leftJoin(seasonsTable, eq(seasonsTable.id, matchesTable.seasonId))
    .where(and(eq(veoMatchesTable.id, veoId), eq(veoMatchesTable.leagueId, leagueId), isNull(veoMatchesTable.removedAt))).limit(1);
  if (!scope) return null;
  const { recording, match, league } = scope;
  const year = scope.year ?? recording.confirmedSource?.campaignYear ?? null;
  const club = league.focusClub ?? "Belconnen";
  const settings = match?.playerSourceSettings ?? {};
  const base = {
    leagueId, veoId, matchId: match?.id ?? null, year, canEdit: false,
    enabled: !!settings.enabled, manualGoalsComplete: !!settings.manualGoalsComplete,
    manualAssistsComplete: !!settings.manualAssistsComplete, gpsKey: settings.gpsKey ?? null,
    autoGoalsComplete: false, autoAssistsComplete: false,
    gpsGroups: [] as Array<{ key: string; label: string; playerCount: number }>,
    gpsNames: [] as string[], players: [] as ReturnType<typeof buildPlayer>[],
    revision: revisionOf(match?.playerSourceSettings ?? null),
  };
  if (!match || !year) return { scope, view: base };
  // An old/cross-campaign link cannot lend ownership to a confirmed recording.
  const [season] = await db.select().from(seasonsTable).where(eq(seasonsTable.id, match.seasonId)).limit(1);
  if (!season || season.leagueId !== leagueId
    || (recording.confirmedSource && recording.confirmedSource.campaignYear !== year)) return null;

  const [a2] = await db.select().from(veoAnalytics2Table).where(and(
    eq(veoAnalytics2Table.leagueId, leagueId), eq(veoAnalytics2Table.veoMatchId, recording.veoMatchId),
  )).limit(1);
  const context = await loadAnalytics2MatchIdentityContext({
    leagueId, veoMatchId: recording.veoMatchId, focusClub: club, focusTeamId: a2?.teamId ?? null,
    fallbackOpponent: recording.opponent,
  });
  const parsed = a2?.status === "complete" && a2.raw
    ? parseAnalytics2Bundle(a2.raw as Analytics2Bundle, a2.fetchedAt?.toISOString() ?? null, context.parserContext)
    : null;
  const own = enrichAnalytics2PlayerIdentities(parsed?.players ?? [], context).filter(p =>
    p.team.side === "own" && (p.team.attributionStatus === "source" || p.team.attributionStatus === "coach_confirmed")
    && p.identity.identityStatus === "resolved" && p.identity.rosterPlayerId != null && p.identity.hubPlayerName);
  const roster = await recordingRoster(leagueId, year, club);
  const [native, leagueRows, goals] = await Promise.all([
    db.select().from(playerStatsTable).where(and(eq(playerStatsTable.matchId, match.id), eq(playerStatsTable.club, club))),
    db.select().from(leaguePlayerStatsTable).where(and(eq(leaguePlayerStatsTable.seasonId, match.seasonId),
      eq(leaguePlayerStatsTable.matchId, match.matchId), eq(leaguePlayerStatsTable.club, club))),
    db.select().from(goalsTable).where(eq(goalsTable.matchId, match.id)),
  ]);
  const rosterNames = new Set([...roster.map(p => nameKey(p.playerName)), ...native.map(p => nameKey(p.playerName))]);
  const ownGoals = goals.filter(g => g.scorerTeam === club
    || (g.scorerTeam !== match.opponent && g.scorer && rosterNames.has(nameKey(g.scorer))));
  const completion = goalEntryCompletion(match.goalsScored, ownGoals);
  base.autoGoalsComplete = completion.goalsComplete;
  base.autoAssistsComplete = completion.assistsComplete;
  base.manualGoalsComplete ||= completion.goalsComplete;
  base.manualAssistsComplete ||= completion.assistsComplete;

  // Only deliberately provisioned source feeds may cross league boundaries.
  const sourceLeague = league.gpsSourceLeagueId && league.gpsSourceSquad ? league.gpsSourceLeagueId : leagueId;
  const squad = league.gpsSourceSquad ?? (/u23/i.test(league.name) ? "U23" : /reserves/i.test(league.name) ? "Reserves" : "1sts");
  const gpsRows = (await db.select().from(gpsSessionsTable).where(and(
    eq(gpsSessionsTable.leagueId, sourceLeague), eq(gpsSessionsTable.year, year),
  ))).filter(r => squadOfRound(r.round) === squad);
  const aliases = await db.select().from(gpsPlayerAliasesTable);
  const links = await db.select().from(playerIdentityLinksTable);
  const canonical = (n: string) => aliases.find(a => a.alias === n)?.canonical ?? n;
  const groups = new Map<string, GpsRow[]>();
  for (const row of gpsRows) {
    const key = gpsGroupKey(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  base.gpsGroups = [...groups].map(([key, rows]) => ({
    key, label: [rows[0].round, rows[0].sessionDate, rows[0].sessionTitle].filter(Boolean).join(" · "),
    playerCount: new Set(rows.map(r => canonical(r.playerName))).size,
  })).sort((a, b) => b.label.localeCompare(a.label));
  const selectedGps = groups.get(settings.gpsKey ?? "") ?? [];
  base.gpsNames = [...new Set(selectedGps.map(r => canonical(r.playerName)))].sort();
  const usedGpsNames = new Set<string>();
  const eligible = roster.filter(r => own.some(p => p.identity.rosterPlayerId === r.id)
    || native.some(p => nameKey(p.playerName) === nameKey(r.playerName)));
  // Explicit mappings reserve names before exact-match mapping, never vice versa.
  for (const player of eligible) {
    const mapped = settings.players?.[String(player.id)]?.gpsName;
    if (mapped && base.gpsNames.includes(mapped)) usedGpsNames.add(mapped);
  }
  for (const player of eligible) {
    const key = nameKey(player.playerName);
    const veoRows = own.filter(p => p.identity.rosterPlayerId === player.id);
    const veo = veoRows.length === 1 ? veoRows[0] : null; // duplicated jerseys/identities are not summed
    const manualRows = native.filter(p => nameKey(p.playerName) === key);
    const sheet = leagueRows.filter(p => nameKey(p.playerName) === key);
    const official: MetricValues = {};
    const minutes = (manualRows.length === 1 ? manualRows[0].minsPlayed : null)
      ?? (sheet.length === 1 ? sheet[0].minsPlayed : null);
    if (minutes != null) official.minutesPlayed = minutes;
    // Match the existing named-player ledger. Legacy scorerTeam labels include
    // full team names and aliases: filtering them would hide manual evidence,
    // wrongly enable a Veo fallback, and double-count that player's goals.
    const goalCount = goals.filter(g => g.scorer && nameKey(g.scorer) === key).length;
    const assistCount = goals.filter(g => g.assist && nameKey(g.assist) === key).length;
    if (goalCount || base.manualGoalsComplete) official.goals = goalCount;
    if (assistCount || base.manualAssistsComplete) official.assists = assistCount;
    const explicitGps = settings.players?.[String(player.id)]?.gpsName;
    let gpsName = explicitGps && base.gpsNames.includes(explicitGps) ? explicitGps : null;
    if (explicitGps === undefined && eligible.filter(r => nameKey(r.playerName) === key).length === 1) {
      const candidates = base.gpsNames.filter(n => {
        const mapped = links.find(l => l.canonical === n)?.seasonStatsName ?? n;
        return nameKey(mapped) === key && !usedGpsNames.has(n);
      });
      if (candidates.length === 1) { gpsName = candidates[0]; usedGpsNames.add(gpsName); }
    }
    const gps = gpsName ? gpsValues(selectedGps.filter(r => canonical(r.playerName) === gpsName)) : {};
    const veoValues: MetricValues = {};
    if (veo) for (const [metric] of METRICS) {
      if (metric in veo.metrics) veoValues[metric] = finite(veo.metrics[metric as keyof typeof veo.metrics]);
    }
    if (/ACT NPLB/i.test(league.name)) delete veoValues.minutesPlayed;
    // Camera duration is only an estimate; impossible values are not offered.
    const actualMinutes = (recording.periods ?? []).reduce<number>((sum, p) => {
      const period = p as { duration?: unknown };
      return sum + Math.max(0, Number(period.duration) || 0);
    }, 0) / 60;
    if (veoValues.minutesPlayed != null && (veoValues.minutesPlayed < 0
      || veoValues.minutesPlayed > (actualMinutes > 0 ? actualMinutes + 1 : 180))) delete veoValues.minutesPlayed;
    base.players.push(buildPlayer(player.id, player.playerName, veo?.identity.jerseyNumber ?? null, gpsName,
      selectPlayerMetrics({ settings, rosterPlayerId: player.id, recording: recording.veoMatchId,
        jersey: veo?.identity.jerseyNumber ?? null, official, gps, veo: veoValues }),
      explicitGps === undefined ? "auto" : explicitGps === null ? "none" : "explicit"));
  }
  // A coach must review the value they actually saw, not a newer count fetched
  // between opening the panel and pressing Confirm.
  base.revision = selectionRevision(settings, {
    recording: recording.veoMatchId, matchId: match.id, year, score: match.goalsScored,
    completion,
    players: [...base.players].sort((a, b) => a.rosterPlayerId - b.rosterPlayerId),
  });
  return { scope, view: base };
}

function buildPlayer(rosterPlayerId: number, playerName: string, shirtNumber: number | null, gpsName: string | null,
  metrics: ReturnType<typeof selectPlayerMetrics>, gpsMappingMode: "auto" | "none" | "explicit") {
  return { rosterPlayerId, playerName, shirtNumber, gpsName, gpsMappingMode, metrics };
}

/** Read-only selections for already-authorised focus-club analytics. Nothing is
 * written into raw GPS, Dribl, manual goals or lineup records. */
export async function selectedStatsForMatches(matchIds: number[], focusClub: string) {
  const result = new Map<number, NonNullable<Awaited<ReturnType<typeof loadPlayerStatSources>>>["view"]["players"]>();
  if (!matchIds.length) return result;
  const recordings = await db.select({ id: veoMatchesTable.id, leagueId: veoMatchesTable.leagueId, matchId: veoMatchesTable.matchId })
    .from(veoMatchesTable).innerJoin(matchesTable, eq(matchesTable.id, veoMatchesTable.matchId))
    .innerJoin(leaguesTable, eq(leaguesTable.id, veoMatchesTable.leagueId))
    .where(and(inArray(veoMatchesTable.matchId, matchIds), eq(leaguesTable.focusClub, focusClub),
      isNotNull(matchesTable.playerSourceSettings),
      isNull(veoMatchesTable.removedAt)));
  const seen = new Set<number>();
  for (const r of recordings) {
    if (!r.matchId || seen.has(r.matchId)) continue;
    seen.add(r.matchId);
    const loaded = await loadPlayerStatSources(r.leagueId, r.id);
    if (loaded) result.set(r.matchId, loaded.view.players);
  }
  return result;
}

export async function supplementByOpponent(input: {
  matches: Array<{ id: number; opponent: string }>; focusClub: string; metric: "goals" | "assists";
  counts: Record<string, Record<string, number>>;
  minutes: Record<string, Record<string, number>>; totalMinutes: Record<string, number>;
}) {
  const selections = await selectedStatsForMatches(input.matches.map(m => m.id), input.focusClub);
  for (const [id, players] of selections) {
    const opponent = input.matches.find(m => m.id === id)?.opponent;
    if (!opponent) continue;
    for (const player of players) {
      const names = Object.keys(input.minutes).filter(n => nameKey(n) === nameKey(player.playerName));
      if (names.length !== 1) continue;
      const name = names[0];
      for (const m of player.metrics) {
        if (m.value == null) continue;
        if (m.key === "minutesPlayed" && m.source === "veo") {
          input.minutes[name][opponent] = (input.minutes[name][opponent] ?? 0) + m.value;
          input.totalMinutes[name] = (input.totalMinutes[name] ?? 0) + m.value;
        } else if (m.key === input.metric && m.source === "veo_confirmed" && m.value > 0) {
          input.counts[name] ??= {};
          input.counts[name][opponent] = (input.counts[name][opponent] ?? 0) + m.value;
        }
      }
    }
  }
}
