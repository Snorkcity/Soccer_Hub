import { and, eq } from "drizzle-orm";
import { db, goalsTable, matchesTable, playerStatsTable } from "@workspace/db";
import { seasonKey, type ParsedPlayer } from "./veoAnalytics2Parser";

export interface FootballFacts {
  goals: number | null;
  opponentGoals: number | null;
  assists: number | null;
  assistsComplete: boolean;
  goalsComplete: boolean;
  scoreKnown?: boolean;
  players: Array<{ key: string; name: string; linkedIdentity: boolean; appearance: boolean | null; minutes?: number | null; goals: number | null; assists: number | null }>;
}

/** Read confirmed Hub facts only. Never write or promote camera observations. */
export async function loadFootballFacts(matchRowId: number | null, focusClub: string,
  parsed: ParsedPlayer[], veoMatchId: string): Promise<FootballFacts | undefined> {
  if (matchRowId == null) return undefined;
  const [match] = await db.select().from(matchesTable).where(eq(matchesTable.id, matchRowId)).limit(1);
  if (!match) return undefined;
  const [stats, goals] = await Promise.all([
    db.select().from(playerStatsTable).where(and(eq(playerStatsTable.matchId, matchRowId), eq(playerStatsTable.club, focusClub))),
    db.select().from(goalsTable).where(and(eq(goalsTable.matchId, matchRowId),
      eq(goalsTable.teamId, match.teamId), eq(goalsTable.seasonId, match.seasonId))),
  ]);
  const roster = new Set(stats.map(s => s.playerName));
  const own = goals.filter(g => g.scorerTeam === focusClub || (!!g.scorer && roster.has(g.scorer) && g.scorerTeam !== match.opponent));
  const goalsComplete = match.goalsScored != null && own.length === match.goalsScored;
  const assistsComplete = goalsComplete && own.every(g => !!g.assist || g.noAssist);
  const unique = new Map(stats.map(s => [s.playerId, s]));
  const nameCount = new Map<string, number>();
  for (const s of unique.values()) nameCount.set(s.playerName, (nameCount.get(s.playerName) ?? 0) + 1);
  const players = [...unique.values()].map(s => {
    const candidates = parsed.map((p, i) => ({ p, key: seasonKey(p, veoMatchId, i) }))
      .filter(({ p }) => p.team.side === "own" && p.identity.hubPlayerId === s.playerId);
    const key = candidates.length === 1 ? candidates[0].key : `own:hub:${s.playerId}`;
    const safeName = nameCount.get(s.playerName) === 1;
    const g = safeName ? own.filter(g => g.scorer === s.playerName && g.scorer !== "OG").length : 0;
    const a = safeName ? own.filter(g => g.assist === s.playerName && g.assist !== "OG").length : 0;
    return { key, name: s.playerName, linkedIdentity: true, appearance: s.appearance, minutes: s.minsPlayed,
      goals: safeName && (g > 0 || (goalsComplete && s.appearance === true)) ? g : null,
      assists: safeName && (a > 0 || (assistsComplete && s.appearance === true)) ? a : null };
  });
  return { goals: match.goalsScored ?? (own.length ? own.length : null), opponentGoals: match.goalsConceded,
    assists: assistsComplete || own.some(g => !!g.assist) ? own.filter(g => !!g.assist && g.assist !== "OG").length : null,
    goalsComplete, assistsComplete, scoreKnown: match.goalsScored != null, players };
}
