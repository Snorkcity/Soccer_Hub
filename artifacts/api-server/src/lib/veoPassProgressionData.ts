import { and, eq } from "drizzle-orm";
import { db, leaguesTable, veoAnalytics2Table, veoMatchesTable, matchesTable, seasonsTable, leagueMatchesTable } from "@workspace/db";
import type { Analytics2Bundle } from "./veo";
import { parseAnalytics2Bundle, seasonKey } from "./veoAnalytics2Parser";
import { enrichAnalytics2PlayerIdentities, loadAnalytics2MatchIdentityContext } from "./veoAnalytics2Identity";
import { computeVeoPassProgression, passJersey, type PassPlayerName } from "./veoPassProgression";

type Source = {
  status: string;
  raw: Analytics2Bundle | null;
  teamId: string | null;
  fetchedAt: Date | null;
};

/** Presentation order comes from the exact linked fixture, never title text or pitch direction. */
export async function loadPassFixtureContext(leagueId: number, veoMatchId: string, focusClub: string) {
  const fixtures = await db.select({
    home: leagueMatchesTable.homeTeam, away: leagueMatchesTable.awayTeam,
  }).from(veoMatchesTable)
    .innerJoin(matchesTable, eq(matchesTable.id, veoMatchesTable.matchId))
    .innerJoin(seasonsTable, and(eq(seasonsTable.id, matchesTable.seasonId), eq(seasonsTable.leagueId, leagueId)))
    .innerJoin(leagueMatchesTable, and(eq(leagueMatchesTable.seasonId, matchesTable.seasonId),
      eq(leagueMatchesTable.matchId, matchesTable.matchId)))
    .where(and(eq(veoMatchesTable.leagueId, leagueId), eq(veoMatchesTable.veoMatchId, veoMatchId)))
    .limit(2);
  const orientations = fixtures.map(f => f.home === focusClub && f.away !== focusClub ? "Home" as const
    : f.away === focusClub && f.home !== focusClub ? "Away" as const : null);
  const ownHomeAway = orientations.length > 0 && orientations.every(v => v != null && v === orientations[0])
    ? orientations[0] : null;
  return { ownTeamName: focusClub, ownHomeAway };
}

/** Uses the same durable identity rule as the existing Veo player season. */
export async function buildVeoPassProgressionEvidence(
  leagueId: number, veoMatchId: string, periods: unknown, opponent: string | null,
  focusClub: string, source: Source | undefined,
) {
  const names: PassPlayerName[] = [];
  const identities = new Map<string, { key: string; name: string; linkedIdentity: boolean }>();
  let players: ReturnType<typeof enrichAnalytics2PlayerIdentities> = [];
  if (source?.raw) {
    const context = await loadAnalytics2MatchIdentityContext({
      leagueId, veoMatchId, focusClub, focusTeamId: source.teamId, fallbackOpponent: opponent,
    });
    const parsed = parseAnalytics2Bundle(source.raw, source.fetchedAt?.toISOString() ?? null, context.parserContext);
    players = enrichAnalytics2PlayerIdentities(parsed.players, context);
    const candidates = new Map<string, Array<{ key: string; name: string; linkedIdentity: boolean }>>();
    players.forEach((p, index) => {
      const jersey = passJersey(p.identity.jerseyNumber);
      if (jersey == null) return;
      const name = p.identity.hubPlayerName ?? p.identity.veoPlayerName ?? `Jersey #${jersey}`;
      names.push({ side: p.team.side, jersey, name });
      const matchKey = `${p.team.side}:${jersey}`;
      const key = seasonKey(p, veoMatchId, index);
      const rows = candidates.get(matchKey) ?? [];
      rows.push({ key, name, linkedIdentity: !key.includes(":match:") });
      candidates.set(matchKey, rows);
    });
    for (const [key, rows] of candidates) {
      // A shirt with competing identities cannot safely be attributed.
      if (new Set(rows.map(r => r.key)).size === 1) identities.set(key, rows[0]);
    }
  }
  const progression = computeVeoPassProgression(source ? { status: source.status, matchEvents: source.raw?.matchEvents } : null, periods, names);
  return { progression, identities, players };
}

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
  return {
    ...computeVeoPassProgression(source ? { status: source.status, matchEvents: source.raw?.matchEvents } : null, periods, names),
    ...await loadPassFixtureContext(leagueId, veoMatchId, league?.focusClub ?? "Your team"),
  };
}
