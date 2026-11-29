import { and, eq } from "drizzle-orm";
import { db, leaguesTable, veoAnalytics2Table } from "@workspace/db";
import type { Analytics2Bundle } from "./veo";
import { parseAnalytics2Bundle } from "./veoAnalytics2Parser";
import { enrichAnalytics2PlayerIdentities, loadAnalytics2MatchIdentityContext } from "./veoAnalytics2Identity";
import { computeVeoPassProgression, type PassPlayerName } from "./veoPassProgression";

/** Caller must already have authorised this recording and applied effective periods. */
export async function loadVeoPassProgression(leagueId: number, veoMatchId: string, periods: unknown, opponent: string | null) {
  const [source] = await db.select({
    status: veoAnalytics2Table.status, raw: veoAnalytics2Table.raw, teamId: veoAnalytics2Table.teamId,
    fetchedAt: veoAnalytics2Table.fetchedAt,
  }).from(veoAnalytics2Table)
    .where(and(eq(veoAnalytics2Table.leagueId, leagueId), eq(veoAnalytics2Table.veoMatchId, veoMatchId))).limit(1);
  const [league] = await db.select({ focusClub: leaguesTable.focusClub }).from(leaguesTable)
    .where(eq(leaguesTable.id, leagueId)).limit(1);
  const names: PassPlayerName[] = [];
  if (source?.raw) {
    const context = await loadAnalytics2MatchIdentityContext({
      leagueId, veoMatchId, focusClub: league?.focusClub ?? "Belconnen",
      focusTeamId: source.teamId, fallbackOpponent: opponent,
    });
    const parsed = parseAnalytics2Bundle(source.raw as Analytics2Bundle, source.fetchedAt?.toISOString() ?? null, context.parserContext);
    for (const p of enrichAnalytics2PlayerIdentities(parsed.players, context)) {
      if (p.identity.jerseyNumber == null) continue;
      names.push({ side: p.team.side, jersey: String(p.identity.jerseyNumber),
        name: p.identity.hubPlayerName ?? p.identity.veoPlayerName ?? `Jersey #${p.identity.jerseyNumber}` });
    }
  }
  return computeVeoPassProgression(source ? { status: source.status, matchEvents: source.raw?.matchEvents } : null, periods, names);
}
