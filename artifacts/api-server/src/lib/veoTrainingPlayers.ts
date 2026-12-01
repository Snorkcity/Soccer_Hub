import { and, eq } from "drizzle-orm";
import {
  db, leagueMatchesTable, leaguePlayerStatsTable, leaguesTable, matchesTable,
  playersTable, playerStatsTable, seasonsTable, veoAnalytics2Table, veoMatchesTable,
} from "@workspace/db";
import { parseAnalytics2Bundle } from "./veoAnalytics2Parser";
import { enrichAnalytics2PlayerIdentities, loadAnalytics2MatchIdentityContext } from "./veoAnalytics2Identity";
import type { Analytics2Bundle } from "./veo";

const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Mirror only confirmed own-player appearances for a manually recorded
 * non-competitive game. Raw Veo metrics remain in Veo and its linked report:
 * they are not evidence of starts, substitutions or official goals/assists.
 *
 * Source markers let corrections/clearing/unlinking remove only our imports.
 * Coach/Dribl rows have no marker and always win.
 */
export async function syncVeoTrainingPlayers(leagueId: number, veoId: number) {
  return db.transaction(async tx => {
    const [recording] = await tx.select().from(veoMatchesTable)
      .where(and(eq(veoMatchesTable.id, veoId), eq(veoMatchesTable.leagueId, leagueId))).for("update");
    if (!recording) return 0;

    // Rebuild our own evidence only; never delete or replace a coach's sheet.
    const clearImports = async () => {
      await tx.delete(leaguePlayerStatsTable).where(eq(leaguePlayerStatsTable.veoMatchId, veoId));
      await tx.delete(playerStatsTable).where(eq(playerStatsTable.veoMatchId, veoId));
    };
    if (recording.removedAt || !recording.matchId) { await clearImports(); return 0; }
    const [scope] = await tx.select({
      match: matchesTable, year: seasonsTable.year, club: leaguesTable.focusClub,
    }).from(matchesTable)
      .innerJoin(seasonsTable, eq(seasonsTable.id, matchesTable.seasonId))
      .innerJoin(leaguesTable, eq(leaguesTable.id, seasonsTable.leagueId))
      .where(and(eq(matchesTable.id, recording.matchId), eq(seasonsTable.leagueId, leagueId)));
    if (!scope || !["friendly", "training_game"].includes(scope.match.matchType)
      || (recording.confirmedSource && recording.confirmedSource.campaignYear !== scope.year)) {
      await clearImports(); return 0;
    }
    const club = scope.club ?? "Belconnen";
    const match = scope.match;
    const [fixture] = await tx.select().from(leagueMatchesTable).where(and(
      eq(leagueMatchesTable.seasonId, match.seasonId), eq(leagueMatchesTable.matchId, match.matchId),
    ));
    if (!fixture || fixture.matchType !== match.matchType
      || (fixture.homeTeam !== club && fixture.awayTeam !== club)) return 0;
    const [a2] = await tx.select().from(veoAnalytics2Table).where(and(
      eq(veoAnalytics2Table.leagueId, leagueId), eq(veoAnalytics2Table.veoMatchId, recording.veoMatchId),
    ));
    if (!a2?.raw || a2.status !== "complete") return 0;
    const context = await loadAnalytics2MatchIdentityContext({
      leagueId, veoMatchId: recording.veoMatchId, focusClub: club,
      focusTeamId: a2.teamId, fallbackOpponent: recording.opponent,
    });
    const parsed = parseAnalytics2Bundle(a2.raw as Analytics2Bundle, a2.fetchedAt?.toISOString() ?? null, context.parserContext);
    const own = enrichAnalytics2PlayerIdentities(parsed.players, context).filter(p =>
      p.team.side === "own" && (p.team.attributionStatus === "source" || p.team.attributionStatus === "coach_confirmed")
      && p.identity.identityStatus === "resolved" && p.identity.rosterPlayerId != null
      && p.identity.hubPlayerName && Object.values(p.metrics).some(v => typeof v === "number" && v > 0));
    await clearImports();
    const saved = await tx.select({ name: leaguePlayerStatsTable.playerName }).from(leaguePlayerStatsTable)
      .where(and(eq(leaguePlayerStatsTable.seasonId, match.seasonId),
        eq(leaguePlayerStatsTable.matchId, match.matchId), eq(leaguePlayerStatsTable.club, club)));
    const legacy = await tx.select({ name: playerStatsTable.playerName }).from(playerStatsTable)
      .where(and(eq(playerStatsTable.matchId, match.id), eq(playerStatsTable.club, club)));
    const used = new Set([...saved, ...legacy].map(p => nameKey(p.name)));
    let imported = 0;
    for (const row of own) {
      const name = row.identity.hubPlayerName!;
      if (used.has(nameKey(name))) continue;
      used.add(nameKey(name));
      let [player] = await tx.select({ id: playersTable.id }).from(playersTable)
        .where(and(eq(playersTable.name, name), eq(playersTable.club, club))).limit(1);
      if (!player) [player] = await tx.insert(playersTable).values({ name, club })
        .returning({ id: playersTable.id });
      await tx.insert(leaguePlayerStatsTable).values({
        matchId: match.matchId, seasonId: match.seasonId, playerName: name, club, year: scope.year,
        shirtNumber: row.identity.jerseyNumber == null ? null : String(row.identity.jerseyNumber),
        appearance: true, started: null, minsPlayed: null, veoMatchId: veoId,
      });
      await tx.insert(playerStatsTable).values({
        matchId: match.id, playerId: player.id, playerName: name, club, year: scope.year,
        appearance: true, started: null, minsPlayed: null, veoMatchId: veoId,
      });
      imported++;
    }
    return imported;
  });
}
