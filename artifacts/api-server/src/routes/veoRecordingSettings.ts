import { Router, type Request, type Response } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { db, leaguesTable, matchesTable, seasonsTable, veoAnalytics2Table, veoMatchesTable } from "@workspace/db";
import { GetVeoRecordingSettingsQueryParams, UpdateVeoRecordingSettingsBody } from "@workspace/api-zod";
import { canSeeYear, getSessionUser, hasModule } from "../middlewares/entryAuth";
import { focusClubForLeagueRequest } from "../lib/focusClub";
import { recordingRoster } from "../lib/veoRecording";
import { syncVeoTrainingPlayers } from "../lib/veoTrainingPlayers";
import { enrichAnalytics2PlayerIdentities, loadAnalytics2MatchIdentityContext } from "../lib/veoAnalytics2Identity";
import { parseAnalytics2Bundle } from "../lib/veoAnalytics2Parser";
import type { Analytics2Bundle } from "../lib/veo";

const router = Router();

async function scope(req: Request, res: Response, leagueId: number, veoId: number) {
  const user = await getSessionUser(req);
  if (!user) { res.status(401).json({ error: "Not signed in." }); return null; }
  const [row] = await db.select({ recording: veoMatchesTable, club: leaguesTable.focusClub, linkedYear: seasonsTable.year })
    .from(veoMatchesTable)
    .innerJoin(leaguesTable, eq(leaguesTable.id, veoMatchesTable.leagueId))
    .leftJoin(matchesTable, eq(matchesTable.id, veoMatchesTable.matchId))
    .leftJoin(seasonsTable, eq(seasonsTable.id, matchesTable.seasonId))
    .where(and(eq(veoMatchesTable.id, veoId), eq(veoMatchesTable.leagueId, leagueId), isNull(veoMatchesTable.removedAt))).limit(1);
  const club = await focusClubForLeagueRequest(req, leagueId);
  if (!row || club !== (row.club ?? "Belconnen")) {
    res.status(404).json({ error: "Recording not found." }); return null;
  }
  const year = row.linkedYear ?? row.recording.confirmedSource?.campaignYear ?? null;
  const allowed = year ? canSeeYear(user, leagueId, year, "veo")
    : hasModule(user, leagueId, "veo") && (user.isSuperadmin || user.leagues.get(leagueId)?.seasonModules == null);
  if (!allowed) { res.status(404).json({ error: "Recording not found." }); return null; }
  // Analysis access does not grant permission to change shared coaching data.
  const canEdit = hasModule(user, leagueId, "data-entry", year ?? undefined);
  return { ...row, year, club, canEdit };
}

router.get("/veo/recording-settings", async (req, res): Promise<void> => {
  const input = GetVeoRecordingSettingsQueryParams.safeParse(req.query);
  if (!input.success) { res.status(400).json({ error: "Choose a recording." }); return; }
  const s = await scope(req, res, input.data.leagueId, input.data.veoId);
  if (!s) return;
  const roster = await recordingRoster(input.data.leagueId, s.year, s.club);
  res.json({
    recordingType: s.recording.recordingType ?? (s.recording.matchId ? "competitive" : "unclassified"),
    campaignYear: s.year, focusClub: s.club, canEdit: s.canEdit, linked: s.recording.matchId != null,
    roster,
    teamOverrides: Object.entries(s.recording.playerTeamOverrides ?? {}).map(([identityKey, side]) => ({ identityKey, side })),
    assignments: Object.entries(s.recording.playerAssignments ?? {}).flatMap(([identityKey, a]) => {
      const player = roster.find(p => p.id === a.rosterPlayerId);
      return player && a.club === s.club && a.year === s.year
        ? [{ identityKey, rosterPlayerId: player.id, playerName: player.playerName }] : [];
    }),
  });
});

router.patch("/veo/recording-settings", async (req, res): Promise<void> => {
  const input = UpdateVeoRecordingSettingsBody.safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: "Invalid recording settings." }); return; }
  const { leagueId, veoId, recordingType, identityKey, rosterPlayerId, teamSide } = input.data;
  const changes = [recordingType !== undefined, rosterPlayerId !== undefined, teamSide !== undefined].filter(Boolean).length;
  if (changes !== 1 || ((recordingType === undefined) !== (identityKey !== undefined))) {
    res.status(400).json({ error: "Change a recording label, player name or player team one at a time." }); return;
  }
  const s = await scope(req, res, leagueId, veoId);
  if (!s) return;
  if (!s.canEdit) { res.status(403).json({ error: "Data Entry access is required to edit recording details." }); return; }
  if (recordingType !== undefined) {
    await db.update(veoMatchesTable).set({ recordingType })
      .where(and(eq(veoMatchesTable.id, veoId), eq(veoMatchesTable.leagueId, leagueId), isNull(veoMatchesTable.removedAt)));
    res.json({ ok: true }); return;
  }
  const roster = await recordingRoster(leagueId, s.year, s.club);
  const player = roster.find(p => p.id === rosterPlayerId);
  if (rosterPlayerId != null && !player) {
    res.status(400).json({ error: "Choose a player from this club's confirmed campaign squad." }); return;
  }
  const [a2] = await db.select().from(veoAnalytics2Table).where(and(
    eq(veoAnalytics2Table.leagueId, leagueId), eq(veoAnalytics2Table.veoMatchId, s.recording.veoMatchId),
  )).limit(1);
  const context = await loadAnalytics2MatchIdentityContext({
    leagueId, veoMatchId: s.recording.veoMatchId, focusClub: s.club,
    focusTeamId: a2?.teamId ?? null, fallbackOpponent: s.recording.opponent,
  });
  const parsed = parseAnalytics2Bundle(a2?.raw as Analytics2Bundle | null, a2?.fetchedAt?.toISOString() ?? null, context.parserContext);
  const enriched = enrichAnalytics2PlayerIdentities(parsed.players, context);
  const sourcePlayer = enriched.find(p => p.identityKey === identityKey);
  if (!sourcePlayer) {
    res.status(400).json({ error: "Player row not found in this recording." }); return;
  }
  if (teamSide !== undefined) {
    const changed = await db.transaction(async tx => {
      const [locked] = await tx.select().from(veoMatchesTable)
        .where(and(eq(veoMatchesTable.id, veoId), eq(veoMatchesTable.leagueId, leagueId), isNull(veoMatchesTable.removedAt))).for("update");
      if (!locked) return false;
      const overrides = { ...(locked.playerTeamOverrides ?? {}) };
      if (teamSide === null) delete overrides[identityKey!];
      else overrides[identityKey!] = teamSide;
      await tx.update(veoMatchesTable).set({ playerTeamOverrides: overrides }).where(eq(veoMatchesTable.id, veoId));
      return true;
    });
    if (!changed) { res.status(404).json({ error: "Recording not found." }); return; }
    await syncVeoTrainingPlayers(leagueId, veoId);
    res.json({ ok: true }); return;
  }
  // No remapping opponent/unassigned data, even if a caller forges the UI request.
  if (sourcePlayer?.team.side !== "own" && rosterPlayerId != null) {
    res.status(400).json({ error: "Only identified own-team rows can be assigned. Opponent and unassigned data stay separate." }); return;
  }
  if (player && enriched.some(p =>
    p.team.side === "own" && p.identityKey !== identityKey && p.identity.rosterPlayerId === player.id)) {
    res.status(409).json({ error: "That player already has another row in this recording. Correct or clear the other assignment first." }); return;
  }
  const result = await db.transaction(async tx => {
    const [locked] = await tx.select().from(veoMatchesTable)
      .where(and(eq(veoMatchesTable.id, veoId), eq(veoMatchesTable.leagueId, leagueId), isNull(veoMatchesTable.removedAt))).for("update");
    if (!locked) return "missing";
    const assignments = { ...(locked.playerAssignments ?? {}) };
    if (player && Object.entries(assignments).some(([key, a]) =>
      key !== identityKey && a.club === s.club && a.year === s.year && a.rosterPlayerId === player.id)) return "duplicate";
    if (player) assignments[identityKey!] = {
      rosterPlayerId: player.id, playerName: player.playerName, club: s.club, year: s.year!,
    };
    else delete assignments[identityKey!];
    await tx.update(veoMatchesTable).set({ playerAssignments: assignments }).where(eq(veoMatchesTable.id, veoId));
    return "ok";
  });
  if (result === "missing") { res.status(404).json({ error: "Recording not found." }); return; }
  if (result === "duplicate") { res.status(409).json({ error: "That player is already assigned to another row in this recording. Clear that assignment first." }); return; }
  await syncVeoTrainingPlayers(leagueId, veoId);
  res.json({ ok: true });
});

export default router;
