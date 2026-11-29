// Isolated development fixtures; no existing football data is changed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
const { Pool } = createRequire(import.meta.resolve("@workspace/db"))("pg");
if (!process.env.DEV_DATABASE_URL || process.env.NODE_ENV === "production") throw new Error("Development only");
const pool = new Pool({ connectionString: process.env.DEV_DATABASE_URL });
let leagueId, seasonId;
const teamIds = [];
try {
  const suffix = crypto.randomUUID();
  const { rows: [admin] } = await pool.query("SELECT id FROM users WHERE is_superadmin=true ORDER BY id LIMIT 1");
  assert.ok(admin);
  const payload = `${Date.now() + 600_000}.${admin.id}`;
  const cookie = `${payload}.${crypto.createHmac("sha256", process.env.SESSION_SECRET).update(payload).digest("base64url")}`;
  leagueId = (await pool.query("INSERT INTO leagues(name,focus_club) VALUES($1,'Scope Club') RETURNING id", [`Football scope ${suffix}`])).rows[0].id;
  seasonId = (await pool.query("INSERT INTO seasons(league_id,year,label) VALUES($1,'2026','Scope season') RETURNING id", [leagueId])).rows[0].id;
  for (const name of ["A", "B"]) teamIds.push((await pool.query(
    "INSERT INTO teams(name,gender,age_group,club_name) VALUES($1,'female','senior','Scope Club') RETURNING id", [`Scope ${name} ${suffix}`])).rows[0].id);
  const [teamA, teamB] = teamIds;
  const matches = [];
  for (const teamId of teamIds) matches.push((await pool.query(
    "INSERT INTO matches(match_id,team_id,season_id,opponent,goals_scored,goals_conceded,match_type) VALUES($1,$2,$3,'Scope opponent',0,0,'competitive') RETURNING id",
    [`scope-${teamId}-${suffix}`, teamId, seasonId])).rows[0].id);
  const sourceA = `source-a-${suffix}`, sourceB = `source-b-${suffix}`;
  async function recording(label, sourceTeam, matchId, value, playerId) {
    const veoId = `scope-${label}-${suffix}`;
    const confirmed = sourceTeam ? { clubSlug: "scope", teamSlug: sourceTeam, teamId: sourceTeam, campaignYear: "2026" } : null;
    await pool.query(`INSERT INTO veo_matches(league_id,veo_match_id,match_id,confirmed_source,recording_type,starts_at,opponent)
      VALUES($1,$2,$3,$4,$5,'2026-04-01T12:00:00Z','Scope opponent')`,
    [leagueId, veoId, matchId, confirmed && JSON.stringify(confirmed), matchId ? "competitive" : "friendly"]);
    const raw = { crossMatchPlayer: { items: [{ team_id: sourceTeam ?? "unknown", player_id: playerId,
      known_name: playerId, jersey_number: 4, stats: [{ type: "football_tackle_total", value }] }] } };
    await pool.query("INSERT INTO veo_analytics2(league_id,veo_match_id,team_id,status,raw) VALUES($1,$2,$3,'complete',$4)",
      [leagueId, veoId, sourceTeam ?? "unknown", JSON.stringify(raw)]);
    return veoId;
  }
  await recording("linked-a", sourceA, matches[0], 2, "Scope player A");
  const linkedB = await recording("linked-b", sourceB, matches[1], 3, "Scope player B");
  await recording("unlinked-a", sourceA, null, 7, "Scope player A");
  await recording("unlinked-b", sourceB, null, 11, "Scope player B");
  await recording("unproven", null, null, 100, "Scope unknown");
  const get = async (teamId, type) => fetch(`http://localhost:80/api/veo/season-football?leagueId=${leagueId}&seasonId=${seasonId}&year=2026&teamId=${teamId}&recordingType=${type}`,
    { headers: { Cookie: `bufc_session=${cookie}` } });
  const evidence = async (teamId, type, total, tackles, expectedName) => {
    const response = await get(teamId, type);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.totalMatches, total, "Only team-owned matches enter coverage");
    assert.equal(body.players.reduce((sum, p) => sum + (p.metrics.find(m => m.key === "tackles")?.value ?? 0), 0), tackles);
    if (expectedName) assert.ok(body.players.every(p => p.name === expectedName), "Other team's player identities excluded");
  };
  await evidence(teamA, "competitive", 1, 2, "Scope player A");
  await evidence(teamB, "competitive", 1, 3, "Scope player B");
  await evidence(teamA, "friendly", 1, 7, "Scope player A");
  await evidence(teamB, "friendly", 1, 11, "Scope player B");
  assert.equal((await get(2147483647, "friendly")).status, 404, "Nonexistent team cannot receive league-wide recordings");
  // Even an explicit provider source is insufficient when linked evidence conflicts.
  await pool.query("UPDATE veo_matches SET confirmed_source=jsonb_set(confirmed_source,'{teamId}',to_jsonb($1::text)) WHERE league_id=$2 AND veo_match_id=$3",
    [sourceA, leagueId, linkedB]);
  await evidence(teamA, "friendly", 0, 0);
  await evidence(teamB, "friendly", 0, 0);
  console.log("PASS football team scope: two Hub teams, uniquely proven unlinked recordings, unproven/conflicting ownership excluded, invalid team rejected; totals and denominators isolated.");
} finally {
  if (leagueId) {
    await pool.query("DELETE FROM veo_analytics2 WHERE league_id=$1", [leagueId]);
    await pool.query("DELETE FROM veo_matches WHERE league_id=$1", [leagueId]);
  }
  if (seasonId) {
    await pool.query("DELETE FROM matches WHERE season_id=$1", [seasonId]);
    await pool.query("DELETE FROM seasons WHERE id=$1", [seasonId]);
  }
  if (leagueId) await pool.query("DELETE FROM leagues WHERE id=$1", [leagueId]);
  for (const id of teamIds) await pool.query("DELETE FROM teams WHERE id=$1", [id]);
  await pool.end();
}
