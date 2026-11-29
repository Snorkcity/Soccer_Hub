import type { LeagueMatch, LeaguePlayerStat, LeagueGoal, Match } from "@workspace/db";
import type { MatchResearchGame, MatchResearchPlayer } from "@workspace/api-zod";

type Inputs = {
  club: string; focusClub: string; supportsMinutes: boolean;
  fixtures: LeagueMatch[]; ownMatches: Match[];
  rosters: LeaguePlayerStat[]; goals: LeagueGoal[];
  veoIds: Set<number>; gpsRounds: Set<string>;
};

/** Read-only projection. Camera/GPS availability is never attached to another club. */
export function buildResearchMatches(input: Inputs): MatchResearchGame[] {
  const { club, focusClub, fixtures, ownMatches, rosters, goals, supportsMinutes } = input;
  const ownById = new Map(ownMatches.map(m => [m.matchId, m]));
  const games: Array<{ fixture?: LeagueMatch; own?: Match; id: string }> = fixtures
    .filter(m => m.homeTeam === club || m.awayTeam === club)
    .map(fixture => ({ fixture, id: fixture.matchId, own: club === focusClub ? ownById.get(fixture.matchId) : undefined }));
  if (club === focusClub) {
    const included = new Set(games.map(m => m.id));
    for (const own of ownMatches) if (!included.has(own.matchId)) games.push({ own, id: own.matchId });
  }
  const rosterByMatch = new Map<string, LeaguePlayerStat[]>();
  for (const p of rosters) {
    if (p.club !== club) continue;
    const group = rosterByMatch.get(p.matchId) ?? [];
    group.push(p); rosterByMatch.set(p.matchId, group);
  }
  const goalsByMatch = new Map<string, LeagueGoal[]>();
  for (const g of goals) {
    if (g.scorerTeam !== club) continue;
    const group = goalsByMatch.get(g.matchId) ?? [];
    group.push(g); goalsByMatch.set(g.matchId, group);
  }
  return games.map(({ fixture, own, id }) => {
    const home = fixture ? fixture.homeTeam === club : null;
    const scored = (fixture ? home ? fixture.homeGoals : fixture.awayGoals : null) ?? own?.goalsScored ?? null;
    const conceded = (fixture ? home ? fixture.awayGoals : fixture.homeGoals : null) ?? own?.goalsConceded ?? null;
    const matchGoals = goalsByMatch.get(id) ?? [];
    const goalsComplete = scored != null && matchGoals.length === scored;
    const assistsComplete = goalsComplete && matchGoals.every(g => !!g.assist?.trim() || g.noAssist);
    const players = new Map<string, MatchResearchPlayer>();
    for (const row of rosterByMatch.get(id) ?? []) {
      const name = row.playerName.trim();
      if (!name || players.has(name)) continue;
      players.set(name, {
        name, shirtNumber: row.shirtNumber, position: row.position,
        started: supportsMinutes ? row.started : null,
        appearance: row.appearance, minutesPlayed: supportsMinutes ? row.minsPlayed : null,
        borrowed: row.borrowed, rosterRecorded: true, goals: null, assists: null,
      });
    }
    const knownGoals = new Map<string, number>(), knownAssists = new Map<string, number>();
    const add = (name: string | null, into: Map<string, number>) => {
      name = name?.trim() ?? "";
      if (!name || /^(OG|own goal)$/i.test(name)) return;
      into.set(name, (into.get(name) ?? 0) + 1);
      if (!players.has(name)) players.set(name, { name, shirtNumber: null, position: null,
        started: null, appearance: null, minutesPlayed: null, goals: null, assists: null,
        borrowed: false, rosterRecorded: false });
    };
    for (const goal of matchGoals) { add(goal.scorer, knownGoals); add(goal.assist, knownAssists); }
    for (const p of players.values()) {
      p.goals = knownGoals.get(p.name) ?? (goalsComplete ? 0 : null);
      p.assists = knownAssists.get(p.name) ?? (assistsComplete ? 0 : null);
    }
    const round = id.split("-")[0];
    const type = fixture?.matchType ?? own?.matchType;
    return {
      matchId: id, matchDate: fixture?.matchDate ?? own?.matchDate ?? null,
      matchType: type === "friendly" || type === "training_game" ? type : "competitive",
      opponent: fixture ? home ? fixture.awayTeam : fixture.homeTeam : own!.opponent,
      homeAway: home == null ? null : home ? "H" : "A",
      scored, conceded,
      result: scored == null || conceded == null ? null : scored > conceded ? "W" : scored < conceded ? "L" : "D",
      ownMatchRowId: club === focusClub ? own?.id ?? null : null,
      hasVeo: club === focusClub && !!own && input.veoIds.has(own.id),
      hasGps: club === focusClub && !!own && (!!own.playerSourceSettings?.gpsKey || input.gpsRounds.has(round) || input.gpsRounds.has(`${round}-1sts`)),
      squadRecorded: (rosterByMatch.get(id)?.length ?? 0) > 0,
      goalsComplete, assistsComplete,
      players: [...players.values()].sort((a, b) => Number(b.started === true) - Number(a.started === true) ||
        (Number(a.shirtNumber) || 999) - (Number(b.shirtNumber) || 999) || a.name.localeCompare(b.name)),
    } satisfies MatchResearchGame;
  }).sort((a, b) => (b.matchDate ?? "").localeCompare(a.matchDate ?? "") || b.matchId.localeCompare(a.matchId));
}
