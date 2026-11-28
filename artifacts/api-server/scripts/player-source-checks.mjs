// Synthetic API regression, invoked by test-veo-recording-settings.mjs.
import assert from "node:assert/strict";

export async function checkPlayerSources({ db, api, leagueId, otherId, veoId, oldVeoId, rosterIds, matchId, seasonId, teamId }) {
  const query = `/veo/player-stat-sources?leagueId=${leagueId}&veoId=${veoId}&year=2027`;
  const { rows: [original] } = await db.query("SELECT raw,veo_match_id FROM veo_analytics2 WHERE league_id=$1 AND veo_match_id=(SELECT veo_match_id FROM veo_matches WHERE id=$2)", [leagueId, veoId]);
  const raw = structuredClone(original.raw);
  const stats = raw.crossMatchPlayer.items[0].stats;
  stats.push({ type: "football_goal_total", value: 1 }, { type: "football_assist_total", value: 1 });
  raw.crossMatchPlayer.items[1].stats[0].value = 0;
  let view;
  let manualGoalId;
  const get = async () => view = await api(query);
  const put = async (patch, user = 0, status = 200) => {
    const result = await api("/entry/player-stat-sources",
      { leagueId, veoId, year: "2027", revision: view.revision, ...patch }, user, status, "PUT");
    if (status === 200) view = result;
    return result;
  };
  const player = () => view.players.find(p => p.rosterPlayerId === rosterIds[1]);
  const metric = key => player().metrics.find(m => m.key === key);
  const updateRaw = () => db.query("UPDATE veo_analytics2 SET raw=$1::jsonb WHERE league_id=$2 AND veo_match_id=$3", [JSON.stringify(raw), leagueId, original.veo_match_id]);
  try {
    await updateRaw();
    await get();
    assert.equal(view.matchId, matchId);
    assert.equal(view.players.length, 2);
    assert.equal(view.enabled, false);
    assert.equal(metric("passes").veoValue, 12);
    assert.equal(metric("passes").value, null);
    assert.equal(metric("goals").veoValue, 1);
    assert.equal(metric("goals").value, null);
    await put({ enabled: true }, 1, 403); // analysis-only
    await api(query, undefined, 2, 404); // different club
    await api(`/veo/player-stat-sources?leagueId=${leagueId}&veoId=${oldVeoId}&year=2027`, undefined, 3, 404);
    await put({ rosterPlayerId: rosterIds[3], choices: [{ key: "passes", choice: "veo" }] }, 0, 400);
    await put({ gpsKey: "wrong-team-or-campaign" }, 0, 400);
    const stale = view.revision;
    await put({ enabled: true });
    assert.equal(metric("passes").value, 12);
    assert.equal(metric("minutesPlayed").value, 20);
    assert.equal(metric("minutesPlayed").source, "veo");
    assert.equal(metric("goals").value, null);
    assert.equal(metric("goals").needsReview, true);
    assert.equal(view.players.find(p => p.rosterPlayerId === rosterIds[0]).metrics.find(m => m.key === "passes").value, 0);
    await put({ revision: stale, enabled: false }, 0, 409);
    await put({ rosterPlayerId: rosterIds[1], choices: [{ key: "passes", choice: "off" }] });
    assert.equal(metric("passes").value, null);
    await put({ rosterPlayerId: rosterIds[1], choices: [{ key: "passes", choice: "auto" }], confirmVeo: ["goals", "assists"] });
    assert.equal(metric("goals").source, "veo_confirmed");
    assert.equal(metric("assists").value, 1);
    const analytics = `teamId=${teamId}&seasonId=${seasonId}`;
    const leaderboard = await api(`/analytics/player-leaderboard?${analytics}`);
    const selected = leaderboard.find(p => p.playerName === "Own U23");
    assert.equal(selected.minsPlayed, 20); assert.equal(selected.goals, 1); assert.equal(selected.assists, 1);
    assert.match(selected.sourceNote, /Veo/);
    const timeline = await api(`/analytics/player-timeline?seasonId=${seasonId}&club=Synthetic%20club&player=Own%20U23`);
    const game = timeline.matches.find(m => m.matchId === "R98-SYN-OPP");
    assert.equal(game.minutes, 20); assert.equal(game.minutesSource, "veo"); assert.equal(game.status, "appearance");
    const goalsByOpp = await api(`/analytics/goals-by-opponent?${analytics}`);
    assert.equal(goalsByOpp.players.find(p => p.playerName === "Own U23").totalGoals, 1);
    const assistsByOpp = await api(`/analytics/assists-by-opponent?${analytics}`);
    assert.equal(assistsByOpp.players.find(p => p.playerName === "Own U23").totalAssists, 1);
    const report = await api(`/analytics/match-report?${analytics}&matchRowId=${matchId}`);
    assert.equal(report.selectedPlayerStats.find(p => p.playerName === "Own U23").metrics.find(m => m.key === "passes").value, 12);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM goals WHERE match_id=$1", [matchId])).rows[0].n, 0);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM gps_sessions WHERE league_id=$1", [leagueId])).rows[0].n, 0);
    // A confirmed manual zero takes precedence even over a reviewed Veo count.
    await put({ manualGoalsComplete: true, manualAssistsComplete: true });
    assert.equal(metric("goals").value, 0); assert.equal(metric("goals").source, "official");
    await put({ rosterPlayerId: rosterIds[1], confirmVeo: ["goals"] }, 0, 400);
    await put({ manualGoalsComplete: false, manualAssistsComplete: false });
    // Refreshes cannot silently change the count a coach reviewed.
    stats.at(-2).value = 2; await updateRaw();
    await put({ rosterPlayerId: rosterIds[1], confirmVeo: ["goals"] }, 0, 409);
    await get();
    assert.equal(metric("goals").source, "missing"); assert.equal(metric("goals").needsReview, true);
    stats.at(-2).value = 1; await updateRaw(); await get();
    await put({ rosterPlayerId: rosterIds[1], clearConfirmations: true });
    assert.equal(metric("goals").value, null);
    const { rows: [manualGoal] } = await db.query(`INSERT INTO goals(match_id,team_id,season_id,scorer,scorer_team)
      VALUES($1,$2,$3,'Own U23','Synthetic full legacy team name') RETURNING id`, [matchId, teamId, seasonId]);
    manualGoalId = manualGoal.id;
    await get(); assert.equal(metric("goals").source, "official"); assert.equal(metric("goals").value, 1);
    const manualLeaders = await api(`/analytics/player-leaderboard?${analytics}`);
    assert.equal(manualLeaders.find(p => p.playerName === "Own U23").goals, 1);
    await db.query("DELETE FROM goals WHERE id=$1", [manualGoalId]); manualGoalId = null;
    // Link a GPS session before this player has uploaded a row.
    for (const [league, year, round, name] of [
      [leagueId, "2027", "TG-1sts", "GPS Firsts"], [leagueId, "2027", "TG-U23", "Wrong squad"],
      [leagueId, "2026", "TG-1sts", "Old campaign"], [otherId, "2027", "TG-1sts", "Wrong club"],
    ]) {
      await db.query(`INSERT INTO gps_sessions(league_id,team_id,year,round,session_date,player_name,tags,split_name,distance_km,top_speed_ms,mins_played)
        VALUES($1,$2,$3,$4,'28/11/2026',$5,'game','game',1,7,3)`, [league, teamId, year, round, name]);
    }
    await get(); assert.equal(view.gpsGroups.length, 1);
    await put({ gpsKey: view.gpsGroups[0].key });
    assert.equal(metric("distanceMetres").value, 1800); assert.equal(metric("distanceMetres").source, "veo");
    assert.deepEqual(view.gpsNames, ["GPS Firsts"]);
    // Later wearable data replaces Veo automatically; zero is authoritative.
    await db.query(`INSERT INTO gps_sessions(league_id,team_id,year,round,session_date,player_name,tags,split_name,distance_km,top_speed_ms,mins_played)
      VALUES($1,$2,'2027','TG-1sts','28/11/2026','Own U23','game','game',0,8,2)`, [leagueId, teamId]);
    await get();
    assert.equal(metric("distanceMetres").source, "gps"); assert.equal(metric("distanceMetres").value, 0);
    assert.equal(metric("topSpeedKmh").value, 28.8);
    assert.equal(metric("minutesPlayed").value, 20); assert.equal(metric("minutesPlayed").source, "veo");
    const gpsReport = await api(`/analytics/match-report?${analytics}&matchRowId=${matchId}`);
    assert.equal(gpsReport.gps.playerCount, 2);
    assert.ok(gpsReport.gps.players.every(p => ["Own U23", "GPS Firsts"].includes(p.name)));
    await put({ rosterPlayerId: rosterIds[1], choices: [{ key: "distanceMetres", choice: "veo" }] });
    assert.equal(metric("distanceMetres").source, "gps"); // even an explicit Veo fallback cannot overrule GPS
    await put({ rosterPlayerId: rosterIds[1], gpsName: "Wrong squad" }, 0, 400);
    await put({ rosterPlayerId: rosterIds[1], gpsName: "GPS Firsts" });
    await put({ rosterPlayerId: rosterIds[0], gpsName: "GPS Firsts" }, 0, 409);
    await put({ rosterPlayerId: rosterIds[1], gpsName: null });
    assert.equal(metric("distanceMetres").source, "veo");
    assert.equal(player().gpsMappingMode, "none");
    await put({ rosterPlayerId: rosterIds[1], gpsName: "" });
    assert.equal(metric("distanceMetres").source, "gps"); assert.equal(player().gpsMappingMode, "auto");
    // Native/manual minutes, including a real zero, always win. Do not invent a substitution.
    await db.query("UPDATE player_stats SET mins_played=0 WHERE match_id=$1 AND player_name='Own U23'", [matchId]);
    await get(); assert.equal(metric("minutesPlayed").value, 0); assert.equal(metric("minutesPlayed").source, "official");
    await put({ gpsKey: null });
    assert.equal(metric("distanceMetres").source, "veo");
    await api("/entry/veo-link", { leagueId, veoId, matchId: null }, 0, 200, "POST");
    await get(); assert.equal(view.matchId, null); assert.equal(view.players.length, 0);
    await api("/entry/veo-link", { leagueId, veoId, matchId }, 0, 200, "POST");
    console.log("PASS: player source opt-in, per-player choices, manual zeros, reviewed goals/assists, later GPS precedence, no duplicate totals, no GPS-duration minutes, stale reviews, mapping, unlink and scope protections.");
  } finally {
    if (manualGoalId) await db.query("DELETE FROM goals WHERE id=$1", [manualGoalId]);
    await db.query("UPDATE veo_analytics2 SET raw=$1::jsonb WHERE league_id=$2 AND veo_match_id=$3", [JSON.stringify(original.raw), leagueId, original.veo_match_id]);
    await db.query("UPDATE matches SET player_source_settings=NULL WHERE id=$1", [matchId]);
    await db.query("UPDATE player_stats SET mins_played=NULL WHERE match_id=$1 AND player_name='Own U23'", [matchId]);
    await db.query("DELETE FROM gps_sessions WHERE league_id=ANY($1::int[])", [[leagueId, otherId]]);
    // Restore appearance imports after the intentional all-zero player fixture.
    await api("/entry/veo-link", { leagueId, veoId, matchId }, 0, 200, "POST");
  }
}
