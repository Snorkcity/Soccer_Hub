import { Router, type IRouter } from "express";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, leaguesTable, matchesTable, seasonsTable, teamsTable, veoMatchesTable, veoAnalytics2Table } from "@workspace/db";
import { GetVeoSeasonFootballQueryParams, GetVeoSeasonFootballResponse, type VeoReportBadge } from "@workspace/api-zod";
import { getSessionUser, canSeeYear } from "../middlewares/entryAuth";
import { focusClubForLeagueRequest } from "../lib/focusClub";
import { recordingTypeCondition } from "../lib/veoRecording";
import { effectiveVeoPeriods } from "../lib/veoDirection";
import { buildVeoPassProgressionEvidence } from "../lib/veoPassProgressionData";
import { loadFootballFacts } from "../lib/footballReportFacts";
import { buildVeoReportOverview } from "../lib/veoReportOverview";
import { attachFootballBadgeEvidence } from "../lib/footballBadgeEvidence";
import { aggregateFootballSeason, type FootballSeasonMatchEvidence } from "../lib/footballSeasonEvidence";
import { seasonKey } from "../lib/veoAnalytics2Parser";
import { sumPassProgressionCounts } from "../lib/veoPassProgressionSeason";
import { unlinkedFootballRecordingBelongsToTeam } from "../lib/footballSeasonScope";

const router: IRouter = Router();
router.get("/veo/season-football", async (req, res): Promise<void> => {
  const query = GetVeoSeasonFootballQueryParams.safeParse(req.query);
  if (!query.success) { res.status(400).json({ error: query.error.message }); return; }
  const { leagueId, year, seasonId, teamId, recordingType } = query.data;
  const user = await getSessionUser(req);
  if (!user) { res.status(401).json({ error: "Not signed in" }); return; }
  if (!canSeeYear(user, leagueId, year, "season-report")) { res.status(403).json({ error: "Access denied" }); return; }
  const [season] = await db.select().from(seasonsTable).where(and(eq(seasonsTable.id, seasonId),
    eq(seasonsTable.leagueId, leagueId), eq(seasonsTable.year, year))).limit(1);
  const [league] = await db.select().from(leaguesTable).where(eq(leaguesTable.id, leagueId)).limit(1);
  const [team] = await db.select({ id: teamsTable.id }).from(teamsTable).where(eq(teamsTable.id, teamId)).limit(1);
  const focusClub = league?.focusClub ?? "Belconnen";
  if (!season || !league || !team || await focusClubForLeagueRequest(req, leagueId) !== focusClub) {
    res.status(404).json({ error: "Campaign not found" }); return;
  }
  // No recording type means every type.
  const hub = await db.select().from(matchesTable).where(and(eq(matchesTable.teamId, teamId),
    eq(matchesTable.seasonId, seasonId), recordingType ? eq(matchesTable.matchType, recordingType) : undefined));
  const linkedProofs = await db.select({
    teamId: matchesTable.teamId,
    campaignYear: sql<string>`COALESCE(${veoMatchesTable.confirmedSource}->>'campaignYear', ${seasonsTable.year}::text)`,
    sourceTeamId: sql<string | null>`${veoMatchesTable.confirmedSource}->>'teamId'`,
  }).from(veoMatchesTable)
    .innerJoin(matchesTable, eq(matchesTable.id, veoMatchesTable.matchId))
    .innerJoin(seasonsTable, eq(seasonsTable.id, matchesTable.seasonId))
    .where(and(eq(veoMatchesTable.leagueId, leagueId), eq(matchesTable.seasonId, seasonId),
      eq(seasonsTable.leagueId, leagueId), isNull(veoMatchesTable.removedAt)));
  const candidates = await db.select({ row: veoMatchesTable }).from(veoMatchesTable)
    .leftJoin(matchesTable, eq(matchesTable.id, veoMatchesTable.matchId))
    .leftJoin(seasonsTable, eq(seasonsTable.id, matchesTable.seasonId))
    .where(and(eq(veoMatchesTable.leagueId, leagueId), isNull(veoMatchesTable.removedAt),
      recordingTypeCondition(recordingType),
      sql`(${veoMatchesTable.matchId} IS NULL OR (${matchesTable.teamId} = ${teamId} AND ${matchesTable.seasonId} = ${seasonId}))`,
      sql`COALESCE(${veoMatchesTable.confirmedSource}->>'campaignYear', ${seasonsTable.year}::text,
        to_char(NULLIF(${veoMatchesTable.startsAt}, '')::timestamptz AT TIME ZONE 'Australia/Sydney', 'YYYY')) = ${year}`))
    .orderBy(sql`${veoMatchesTable.id} DESC`);
  const recordings = candidates.filter(({ row }) => row.matchId != null
    || unlinkedFootballRecordingBelongsToTeam(row.confirmedSource, teamId, year, linkedProofs));
  const sources = recordings.length ? await db.select().from(veoAnalytics2Table)
    .where(and(eq(veoAnalytics2Table.leagueId, leagueId), inArray(veoAnalytics2Table.veoMatchId, recordings.map(r => r.row.veoMatchId)))) : [];
  const sourceById = new Map(sources.map(s => [s.veoMatchId, s]));
  const chosen = new Map<string, typeof recordings[number]["row"] | null>();
  for (const { row } of recordings) {
    const key = row.matchId == null ? `veo:${row.veoMatchId}` : `hub:${row.matchId}`;
    if (!chosen.has(key)) chosen.set(key, row);
  }
  for (const match of hub) if (!chosen.has(`hub:${match.id}`)) chosen.set(`hub:${match.id}`, null);
  const records: FootballSeasonMatchEvidence[] = [];
  const identityAliases = new Map<string, Set<string>>();
  // Bounded, saved-only reads: no Veo network fetches and no data mutation.
  const selected = [...chosen.entries()];
  for (let offset = 0; offset < selected.length; offset += 4) {
    await Promise.all(selected.slice(offset, offset + 4).map(async ([key, row]) => {
    const match = hub.find(m => `hub:${m.id}` === key);
    const veoId = row?.veoMatchId ?? key;
    const source = sourceById.get(veoId) as Parameters<typeof buildVeoPassProgressionEvidence>[5];
    const periods = effectiveVeoPeriods(row?.periods, row?.directionOverrides);
    const evidence = await buildVeoPassProgressionEvidence(leagueId, veoId, periods, row?.opponent ?? match?.opponent ?? null, focusClub, source);
    evidence.players.forEach((p, i) => {
      if (p.team.side !== "own" || p.identity.hubPlayerId == null) return;
      const hubKey = `own:hub:${p.identity.hubPlayerId}`;
      const aliases = identityAliases.get(hubKey) ?? new Set<string>();
      aliases.add(seasonKey(p, veoId, i)); identityAliases.set(hubKey, aliases);
    });
    const facts = await loadFootballFacts(row?.matchId ?? match?.id ?? null, focusClub, evidence.players, veoId);
    const overview = buildVeoReportOverview({ source, periods, focusClub, progression: evidence.progression,
      players: evidence.players, identities: evidence.identities, facts, veoMatchId: veoId,
      opponent: row?.opponent ?? match?.opponent ?? "Opponent", officialGoals: facts?.goals ?? null, possession: null });
    const p = evidence.progression;
    const extra: VeoReportBadge[] = [
      ["attempted", "Pass attempts", p.own.attempted],
      ["forwardAttempts", "Forward pass attempts", p.own.forward],
      ["progressiveCompleted", "Progressive passes", p.own.completedLocated > 0 ? p.own.progressiveCompleted : null],
      ["finalThirdEntries", "Final-third entries", p.own.finalThirdEntries],
      ["withinFinalThird", "Completed passes within final third", p.own.withinFinalThird],
      ["sideways", "Sideways pass attempts", p.own.sideways],
      ["backward", "Backward pass attempts", p.own.backward],
      ["averageLengthMetres", "Average pass length (m)", p.own.averageLengthMetres],
      ["averageEntryLengthMetres", "Average entry pass length (m)", p.own.averageEntryLengthMetres],
    ].map(([key, label, value]) => ({ key: String(key), label: String(label),
      value: value != null && p.available && (key === "attempted" || p.own.located > 0) ? Number(value) : null,
      total: null, unit: null, source: p.available ? "Veo pass events" : "Unavailable", detail: "" }));
    attachFootballBadgeEvidence(extra, { players: evidence.players, veoMatchId: veoId, opponent: row?.opponent ?? "Opponent",
      events: null, progression: p, identities: evidence.identities });
    const passSamples = new Map<string, { located: number; finalThirdEntries: number }>();
    for (const player of p.players.filter(p => p.side === "own")) {
      const identity = evidence.identities.get(player.key);
      const playerKey = identity?.key ?? `own:match:${veoId}:${player.key}`;
      const current = passSamples.get(playerKey);
      passSamples.set(playerKey, { located: (current?.located ?? 0) + player.counts.located,
        finalThirdEntries: (current?.finalThirdEntries ?? 0) + player.counts.finalThirdEntries });
    }
    // A durable player may wear more than one shirt. Average the same-feed
    // lengths with real pass denominators, never by adding shirt averages.
    for (const badge of extra.filter(b => b.key.startsWith("average"))) {
      const grouped = new Map<string, typeof p.players[number]["counts"][]>();
      for (const player of p.players.filter(p => p.side === "own" && p.jersey != null)) {
        const identity = evidence.identities.get(player.key);
        const playerKey = identity?.key ?? `own:match:${veoId}:${player.key}`;
        grouped.set(playerKey, [...(grouped.get(playerKey) ?? []), player.counts]);
      }
      if (badge.breakdown) badge.breakdown.players = [...grouped].flatMap(([key, rows]) => {
        const value = sumPassProgressionCounts(rows)[badge.key as "averageLengthMetres" | "averageEntryLengthMetres"];
        const player = badge.breakdown!.players.find(p => p.key === key);
        return player && value != null ? [{ ...player, value }] : [];
      });
    }
    // Minutes for per-90 views: the Hub's recorded minutes first, otherwise Veo's
    // tracked time. NPLB rolling subs never support minute-based figures.
    const minutes = new Map<string, { value: number; source: "hub" | "veo" }>();
    if (!/ACT NPLB/i.test(league.name)) {
      const length = (periods ?? []).reduce<number>((sum, p) => sum + Math.max(0, Number((p as { duration?: unknown }).duration) || 0), 0) / 60;
      const tracked = evidence.players.map((p, i) => ({ p, key: seasonKey(p, veoId, i) })).filter(t => t.p.team.side === "own");
      for (const { p, key: playerKey } of tracked) {
        const value = Number(p.metrics.minutesPlayed);
        // Two shirts on one identity are ambiguous, and impossible durations are ignored.
        if (tracked.filter(t => t.key === playerKey).length === 1 && value > 0 && value <= (length > 0 ? length + 1 : 180))
          minutes.set(playerKey, { value, source: "veo" });
      }
      for (const p of facts?.players ?? []) {
        if (p.minutes != null && p.minutes > 0) minutes.set(p.key, { value: p.minutes, source: "hub" });
      }
    }
    records.push({ minutes, key, date: row?.startsAt ?? match?.matchDate ?? null, opponent: row?.opponent ?? match?.opponent ?? null,
      facts, passSamples, badges: [...overview.attacking.filter(b => ["goals", "assists", "dribbles"].includes(b.key)),
        ...overview.defending, ...overview.distribution.filter(b => ["completed", "forward"].includes(b.key)), ...extra] });
    }));
  }
  // A Hub-only match may lack the roster ID present in another recording.
  // Bridge only a proven one-to-one identity, never a matching name or shirt.
  for (const record of records) {
    const canonical = (key: string) => {
      const aliases = identityAliases.get(key);
      return aliases?.size === 1 ? [...aliases][0] : key;
    };
    for (const p of record.facts?.players ?? []) p.key = canonical(p.key);
    for (const badge of record.badges) for (const p of badge.breakdown?.players ?? []) p.key = canonical(p.key);
    if (record.minutes) record.minutes = new Map([...record.minutes].map(([key, value]) => [canonical(key), value]));
    if (record.passSamples) record.passSamples = new Map([...record.passSamples].map(([key, value]) => [canonical(key), value]));
  }
  const result = aggregateFootballSeason(records);
  result.note += " Unlinked recordings are included only when a confirmed Veo source is uniquely tied to this Hub team by a linked match in the same campaign; otherwise they are excluded from both totals and coverage.";
  res.json(GetVeoSeasonFootballResponse.parse(result));
});
export default router;
