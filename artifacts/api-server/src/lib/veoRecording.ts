import { and, asc, eq, or, sql } from "drizzle-orm";
import { db, leaguesTable, seasonRosterTable, seasonsTable, veoMatchesTable } from "@workspace/db";
import { GetVeoPlayerSeasonQueryParams } from "@workspace/api-zod";

export const recordingTypeExpression = sql<string>`COALESCE(${veoMatchesTable.recordingType},
  CASE WHEN ${veoMatchesTable.matchId} IS NOT NULL THEN 'competitive' ELSE 'unclassified' END)`;

export function recordingTypeCondition(value: unknown) {
  if (value == null) return undefined;
  const parsed = GetVeoPlayerSeasonQueryParams.shape.recordingType.safeParse(value);
  // Invalid filters must not silently broaden the returned data.
  return parsed.success && parsed.data
    ? sql`${recordingTypeExpression} = ${parsed.data}`
    : sql`false`;
}

export async function recordingRoster(leagueId: number, year: string | null, club: string) {
  if (!year) return [];
  const [league] = await db.select({ focusClub: leaguesTable.focusClub }).from(leaguesTable)
    .where(eq(leaguesTable.id, leagueId)).limit(1);
  if (!league || (league.focusClub ?? "Belconnen") !== club) return [];
  return db.select({
    id: seasonRosterTable.id,
    playerName: seasonRosterTable.playerName,
    squad: seasonRosterTable.squad,
  }).from(seasonRosterTable)
    .innerJoin(seasonsTable, eq(seasonsTable.id, seasonRosterTable.seasonId))
    .where(and(eq(seasonsTable.year, year), or(
      eq(seasonsTable.leagueId, leagueId),
      eq(seasonRosterTable.gpsLeagueId, leagueId),
    )))
    .orderBy(asc(seasonRosterTable.squad), asc(seasonRosterTable.playerName));
}
