import { Router, type Request, type Response } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { db, leaguesTable, matchesTable, seasonsTable, veoMatchesTable } from "@workspace/db";
import {
  GetPlayerStatSourcesQueryParams, GetPlayerStatSourcesResponse,
  UpdatePlayerStatSourcesBody, UpdatePlayerStatSourcesResponse,
} from "@workspace/api-zod";
import { canSeeYear, getSessionUser, hasModule } from "../middlewares/entryAuth";
import { focusClubForLeagueRequest } from "../lib/focusClub";
import { loadPlayerStatSources } from "../lib/playerStatSources";
import { revisionOf, type PlayerSourceSettings } from "../lib/playerStatSelection";

const router = Router();
async function authorised(req: Request, res: Response, leagueId: number, veoId: number, write = false) {
  const user = await getSessionUser(req);
  if (!user) { res.status(401).json({ error: "Not signed in." }); return null; }
  const [scope] = await db.select({ recording: veoMatchesTable, year: seasonsTable.year, club: leaguesTable.focusClub })
    .from(veoMatchesTable).innerJoin(leaguesTable, eq(leaguesTable.id, veoMatchesTable.leagueId))
    .leftJoin(matchesTable, eq(matchesTable.id, veoMatchesTable.matchId))
    .leftJoin(seasonsTable, eq(seasonsTable.id, matchesTable.seasonId))
    .where(and(eq(veoMatchesTable.id, veoId), eq(veoMatchesTable.leagueId, leagueId), isNull(veoMatchesTable.removedAt))).limit(1);
  const year = scope?.year ?? scope?.recording.confirmedSource?.campaignYear;
  const allowed = year ? canSeeYear(user, leagueId, year, "veo")
    : hasModule(user, leagueId, "veo") && (user.isSuperadmin || user.leagues.get(leagueId)?.seasonModules == null);
  if (!scope || await focusClubForLeagueRequest(req, leagueId) !== (scope.club ?? "Belconnen")
    || !allowed
    || (scope.recording.confirmedSource && scope.recording.confirmedSource.campaignYear !== year)) {
    res.status(404).json({ error: "Recording not found in this campaign." }); return null;
  }
  const canEdit = !!year && hasModule(user, leagueId, "data-entry", year);
  if (write && !canEdit) { res.status(403).json({ error: "Data Entry access is required to change sources." }); return null; }
  return { ...scope, year, canEdit };
}

router.get("/veo/player-stat-sources", async (req, res): Promise<void> => {
  const parsed = GetPlayerStatSourcesQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Choose a recording." }); return; }
  const { leagueId, veoId } = parsed.data;
  const scope = await authorised(req, res, leagueId, veoId);
  if (!scope) return;
  const loaded = await loadPlayerStatSources(leagueId, veoId);
  if (!loaded) { res.status(404).json({ error: "Recording not found." }); return; }
  res.json(GetPlayerStatSourcesResponse.parse({ ...loaded.view, canEdit: scope.canEdit }));
});

class SelectionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

router.put("/entry/player-stat-sources", async (req, res): Promise<void> => {
  const parsed = UpdatePlayerStatSourcesBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid player source choices." }); return; }
  const body = parsed.data;
  const scope = await authorised(req, res, body.leagueId, body.veoId, true);
  if (!scope) return;
  if (body.year !== scope.year) { res.status(403).json({ error: "Choose the recording's actual campaign." }); return; }
  if (!scope.recording.matchId) { res.status(409).json({ error: "Link this recording to a Hub match first." }); return; }
  const loaded = await loadPlayerStatSources(body.leagueId, body.veoId);
  if (!loaded?.scope.match) { res.status(404).json({ error: "Linked match not found." }); return; }
  const playerEdit = body.gpsName !== undefined || body.choices !== undefined
    || body.confirmVeo !== undefined || body.clearConfirmations !== undefined;
  const player = loaded.view.players.find(p => p.rosterPlayerId === body.rosterPlayerId);
  if (playerEdit && !player) { res.status(400).json({ error: "Choose a resolved own-team player." }); return; }
  if (body.gpsKey != null && !loaded.view.gpsGroups.some(g => g.key === body.gpsKey)) {
    res.status(400).json({ error: "That GPS session is not available for this team and campaign." }); return;
  }
  if (body.gpsName && !loaded.view.gpsNames.includes(body.gpsName)) {
    res.status(400).json({ error: "Choose a player from the linked GPS session." }); return;
  }
  try {
    await db.transaction(async tx => {
      const [recording] = await tx.select().from(veoMatchesTable)
        .where(eq(veoMatchesTable.id, body.veoId)).for("update");
      if (!recording || recording.removedAt || recording.matchId !== loaded.scope.match!.id)
        throw new SelectionError(409, "The match link changed. Reload before saving.");
      const [match] = await tx.select().from(matchesTable).where(eq(matchesTable.id, recording.matchId)).for("update");
      if (!match || match.seasonId !== loaded.scope.match!.seasonId
        || match.teamId !== loaded.scope.match!.teamId || loaded.view.revision !== body.revision
        || revisionOf(match.playerSourceSettings) !== body.revision.split(":")[0])
        throw new SelectionError(409, "Source choices changed. Reload before saving your change.");
      const next: PlayerSourceSettings = structuredClone(match.playerSourceSettings ?? {});
      if (body.enabled !== undefined) next.enabled = body.enabled;
      if (body.gpsKey !== undefined) {
        next.gpsKey = body.gpsKey;
        // A different match's wearable session must not inherit player mappings.
        if (next.gpsKey !== match.playerSourceSettings?.gpsKey)
          for (const p of Object.values(next.players ?? {})) delete p.gpsName;
      }
      if (body.manualGoalsComplete !== undefined) next.manualGoalsComplete = body.manualGoalsComplete;
      if (body.manualAssistsComplete !== undefined) next.manualAssistsComplete = body.manualAssistsComplete;
      if (playerEdit && player) {
        next.players ??= {};
        const p = next.players[String(player.rosterPlayerId)] ??= {};
        if (body.gpsName !== undefined) {
          if (body.gpsName && Object.entries(next.players).some(([id, other]) =>
            id !== String(player.rosterPlayerId) && other.gpsName === body.gpsName))
            throw new SelectionError(409, "That GPS player is already assigned to another player.");
          if (body.gpsName === "") delete p.gpsName; else p.gpsName = body.gpsName;
        }
        if (body.choices) {
          p.choices ??= {};
          for (const choice of body.choices) p.choices[choice.key] = choice.choice;
        }
        if (body.clearConfirmations) delete p.confirmed;
        for (const key of body.confirmVeo ?? []) {
          const metric = player.metrics.find(m => m.key === key)!;
          if (metric.officialValue != null)
            throw new SelectionError(400, "Manual/Dribl figures are already available and remain authoritative.");
          if (metric.veoValue == null || !Number.isInteger(metric.veoValue) || metric.veoValue < 0
            || (match.goalsScored != null && metric.veoValue > match.goalsScored))
            throw new SelectionError(400, "This Veo count cannot be confirmed against the saved match score.");
          p.confirmed ??= {};
          p.confirmed[key] = { value: metric.veoValue, recording: recording.veoMatchId, jersey: player.shirtNumber };
          p.choices ??= {};
          p.choices[key] = "veo";
          // Review cannot allocate more player goals/assists than the match score.
          const total = loaded.view.players.reduce((sum, row) => {
            const m = row.metrics.find(metric => metric.key === key)!;
            if (row.rosterPlayerId === player.rosterPlayerId) return sum + metric.veoValue!;
            const c = next.players?.[String(row.rosterPlayerId)]?.confirmed?.[key];
            return sum + (m.officialValue ?? (c?.recording === recording.veoMatchId && c.value === m.veoValue
              && c.jersey === row.shirtNumber ? c.value : 0));
          }, 0);
          if (match.goalsScored != null && total > match.goalsScored)
            throw new SelectionError(400, "Those player counts exceed the saved team score. Review them before confirming.");
        }
      }
      await tx.update(matchesTable).set({ playerSourceSettings: next }).where(eq(matchesTable.id, match.id));
    });
  } catch (error) {
    if (error instanceof SelectionError) { res.status(error.status).json({ error: error.message }); return; }
    throw error;
  }
  const refreshed = await loadPlayerStatSources(body.leagueId, body.veoId);
  if (!refreshed) { res.status(409).json({ error: "The recording changed. Reload its source choices." }); return; }
  res.json(UpdatePlayerStatSourcesResponse.parse({ ...refreshed.view, canEdit: true }));
});

export default router;
