import { Router } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, seasonsTable, leaguesTable, clubsTable, leagueMatchesTable, matchesTable, leagueGoalsTable,
  leaguePlayerStatsTable, veoMatchesTable, gpsSessionsTable } from "@workspace/db";
import type { Match } from "@workspace/db";
import { GetMatchResearchQueryParams, GetMatchResearchResponse, isActNplbLeague } from "@workspace/api-zod";
import { focusClubForRequest } from "../lib/focusClub";
import { buildResearchMatches } from "../lib/matchResearch";

const router = Router();
router.get("/analytics/match-research", async (req, res): Promise<void> => {
  const query = GetMatchResearchQueryParams.safeParse(req.query);
  if (!query.success) { res.status(400).json({ error: query.error.message }); return; }
  const { teamId, seasonId } = query.data;
  const [season] = await db.select({ year: seasonsTable.year, leagueId: seasonsTable.leagueId,
    leagueName: leaguesTable.name, configuredClub: leaguesTable.focusClub })
    .from(seasonsTable).innerJoin(leaguesTable, eq(seasonsTable.leagueId, leaguesTable.id))
    .where(eq(seasonsTable.id, seasonId));
  if (!season) { res.status(404).json({ error: "Season not found" }); return; }
  const focusClub = await focusClubForRequest(req, seasonId);
  const [fixtures, registeredClubs] = await Promise.all([
    db.select().from(leagueMatchesTable).where(eq(leagueMatchesTable.seasonId, seasonId)),
    db.select({ name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.leagueId, season.leagueId)),
  ]);
  const clubs = [...new Set([focusClub, ...registeredClubs.map(c => c.name), ...fixtures.flatMap(m => [m.homeTeam, m.awayTeam])])]
    .sort((a, b) => a.localeCompare(b));
  const selectedClub = query.data.club?.trim() || focusClub;
  if (!clubs.includes(selectedClub)) { res.status(404).json({ error: "Club not found in this competition season" }); return; }
  const [candidates, rosters, goals] = await Promise.all([
    selectedClub === focusClub
      ? db.select().from(matchesTable).where(and(eq(matchesTable.seasonId, seasonId), eq(matchesTable.teamId, teamId)))
      : Promise.resolve<Match[]>([]),
    db.select().from(leaguePlayerStatsTable).where(and(eq(leaguePlayerStatsTable.seasonId, seasonId), eq(leaguePlayerStatsTable.club, selectedClub))),
    db.select().from(leagueGoalsTable).where(and(eq(leagueGoalsTable.seasonId, seasonId), eq(leagueGoalsTable.scorerTeam, selectedClub))),
  ]);
  const fixtureById = new Map(fixtures.map(m => [m.matchId, m]));
  // Legacy detail rows describe the configured club, not every competition club.
  // Never attach those private recordings/GPS links to another member's club.
  const ownMatches = candidates.filter(m => {
    const fixture = fixtureById.get(m.matchId);
    if (!fixture) return focusClub === (season.configuredClub ?? "Belconnen");
    return fixture.homeTeam === focusClub ? fixture.awayTeam === m.opponent
      : fixture.awayTeam === focusClub && fixture.homeTeam === m.opponent;
  });
  const ownIds = ownMatches.map(m => m.id);
  const [veo, gps] = await Promise.all([
    ownIds.length ? db.select({ matchId: veoMatchesTable.matchId }).from(veoMatchesTable)
      .where(and(eq(veoMatchesTable.leagueId, season.leagueId), inArray(veoMatchesTable.matchId, ownIds))) : Promise.resolve([]),
    ownIds.length ? db.selectDistinct({ round: gpsSessionsTable.round }).from(gpsSessionsTable)
      .where(and(eq(gpsSessionsTable.teamId, teamId), eq(gpsSessionsTable.year, String(season.year)), eq(gpsSessionsTable.splitName, "game"))) : Promise.resolve([]),
  ]);
  const supportsMinutes = !isActNplbLeague(season.leagueName);
  const matches = buildResearchMatches({
    club: selectedClub, focusClub, supportsMinutes, fixtures, ownMatches, rosters, goals,
    veoIds: new Set(veo.flatMap(v => v.matchId == null ? [] : [v.matchId])),
    gpsRounds: new Set(gps.flatMap(g => g.round == null ? [] : [g.round])),
  });
  res.json(GetMatchResearchResponse.parse({ focusClub, selectedClub, clubs, supportsMinutes, matches }));
});
export default router;
