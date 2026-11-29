import assert from "node:assert/strict";

/** Synthetic-fixture checks; originals restored before the wider regression resumes. */
export async function checkGoalEntry({ db, api, leagueId, veoId, seasonId, teamId, matchId }) {
  const { rows: [original] } = await db.query(
    "SELECT v.periods,a.raw,a.veo_match_id,m.goals_scored FROM veo_matches v JOIN matches m ON m.id=v.match_id JOIN veo_analytics2 a ON a.veo_match_id=v.veo_match_id AND a.league_id=v.league_id WHERE v.id=$1", [veoId]);
  const raw = structuredClone(original.raw);
  raw.matchEvents = { events: [
    { eventType: "FootballPass", team: "Own", periodId: 2, periodTimeMs: 238000, videoTimeMs: 2580000, playerJersey: "2", outcome: "1", x: 0.4, z: 0.5 },
    { eventType: "FootballShot", team: "Own", periodId: 2, periodTimeMs: 240000, videoTimeMs: 2582000, playerJersey: "1", outcome: "1", x: 0.1, z: 0.5 },
    { eventType: "FootballGoal", team: "Own", periodId: 2, periodTimeMs: 240100, videoTimeMs: 2582100, playerJersey: "1" },
  ] };
  const query = `/veo/player-stat-sources?leagueId=${leagueId}&veoId=${veoId}&year=2027`;
  const fixture = "R98-SYN-OPP";
  const goal = { teamId, seasonId, matchId: fixture, scorerTeam: "Synthetic club", scorer: "Own Firsts", minuteScored: 34 };
  let goalId;
  let copyId;
  const extraGoals = [];
  try {
    await db.query("UPDATE veo_matches SET periods=$1::jsonb WHERE id=$2", [
      JSON.stringify([{ duration: 1800, timeframe: [14, 1814] }, { duration: 1800, timeframe: [2342, 4142] }, { duration: 1200, timeframe: [4601, 5801] }]), veoId]);
    await db.query("UPDATE veo_analytics2 SET raw=$1::jsonb WHERE league_id=$2 AND veo_match_id=$3", [JSON.stringify(raw), leagueId, original.veo_match_id]);
    let v = await api(query);
    assert.equal(v.autoGoalsComplete, false); assert.equal(v.autoAssistsComplete, false);
    await api("/entry/goal", { ...goal, noAssist: true, assist: "Own U23" }, 0, 400, "POST");
    const saved = await api("/entry/goal", goal, 0, 201, "POST");
    goalId = saved.leagueGoalId; copyId = saved.belconnenGoalId;
    assert.equal((await api(query)).autoGoalsComplete, false);
    for (let n = 1; n < original.goals_scored; n++) {
      extraGoals.push(await api("/entry/goal", { ...goal, minuteScored: 34 + n, noAssist: true }, 0, 201, "POST"));
    }
    v = await api(query);
    assert.equal(v.autoGoalsComplete, true); assert.equal(v.manualGoalsComplete, true);
    assert.equal(v.autoAssistsComplete, false);
    assert.equal(v.players.find(p => p.playerName === "Own U23").metrics.find(m => m.key === "goals").value, 0);
    let suggestions = await api(`/veo/goal-sequences?leagueId=${leagueId}&matchId=${fixture}`);
    assert.equal(suggestions.goals.length, 1);
    assert.equal(suggestions.goals[0].periodLabel, "2nd third");
    assert.equal(suggestions.goals[0].periodMinute, 4);
    assert.equal(suggestions.goals[0].matchMinute, 34);
    assert.equal(suggestions.goals[0].officialGoal.id, copyId);
    const edit = patch => api(`/entry/goal/${goalId}`, { scorerTeam: goal.scorerTeam, scorer: goal.scorer, minuteScored: 34, ...patch }, 0, 200, "PATCH");
    await edit({ noAssist: true });
    let logged = await api(`/entry/goals?seasonId=${seasonId}&matchId=${fixture}`);
    assert.equal(logged.goals[0].noAssist, true); assert.equal(logged.goals[0].assist, null);
    assert.equal((await db.query("SELECT no_assist FROM goals WHERE id=$1", [copyId])).rows[0].no_assist, true);
    v = await api(query);
    assert.equal(v.autoAssistsComplete, true);
    assert.ok(v.players.every(p => p.metrics.find(m => m.key === "assists").value === 0));
    await api(`/entry/goal/${goalId}`, { ...goal, noAssist: true, assist: "Own U23" }, 0, 400, "PATCH");
    await edit({ assist: "Own U23", noAssist: false });
    v = await api(query);
    assert.equal(v.autoAssistsComplete, true);
    assert.equal(v.players.find(p => p.playerName === "Own U23").metrics.find(m => m.key === "assists").value, 1);
    await edit({ assist: null, noAssist: false });
    v = await api(query); assert.equal(v.autoAssistsComplete, false);
    await db.query("UPDATE matches SET goals_scored=$1 WHERE id=$2", [original.goals_scored + 1, matchId]);
    v = await api(query); assert.equal(v.autoGoalsComplete, false); assert.equal(v.autoAssistsComplete, false);
    await db.query("UPDATE matches SET goals_scored=$1 WHERE id=$2", [original.goals_scored, matchId]);
    await api(`/entry/goal/${goalId}`, undefined, 1, 403, "DELETE");
    await api(`/entry/goal/${goalId}`, undefined, 0, 200, "DELETE");
    v = await api(query); assert.equal(v.autoGoalsComplete, false); assert.equal(v.autoAssistsComplete, false);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM goals WHERE id=$1", [copyId])).rows[0].n, 0);
    goalId = undefined;
    await db.query("UPDATE veo_matches SET periods=$1::jsonb WHERE id=$2", [JSON.stringify([{ timeframe: [14, 1814] }, {}, { duration: 1200 }]), veoId]);
    raw.matchEvents.events.forEach(e => { e.periodId = 3; });
    await db.query("UPDATE veo_analytics2 SET raw=$1::jsonb WHERE league_id=$2 AND veo_match_id=$3", [JSON.stringify(raw), leagueId, original.veo_match_id]);
    suggestions = await api(`/veo/goal-sequences?leagueId=${leagueId}&matchId=${fixture}`);
    assert.equal(suggestions.goals[0].matchMinute, null);
    assert.equal(suggestions.goals[0].officialGoal, null);
    console.log("PASS: automatic goals/assists, blank versus No assist, dual copies, edits/deletes/score changes, permissions and second-third suggestion clocks.");
  } finally {
    if (goalId) await db.query("DELETE FROM league_goals WHERE id=$1", [goalId]);
    if (copyId) await db.query("DELETE FROM goals WHERE id=$1", [copyId]);
    for (const g of extraGoals) {
      await db.query("DELETE FROM league_goals WHERE id=$1", [g.leagueGoalId]);
      await db.query("DELETE FROM goals WHERE id=$1", [g.belconnenGoalId]);
    }
    await db.query("UPDATE matches SET goals_scored=$1 WHERE id=$2", [original.goals_scored, matchId]);
    await db.query("UPDATE veo_matches SET periods=$1::jsonb WHERE id=$2", [JSON.stringify(original.periods), veoId]);
    await db.query("UPDATE veo_analytics2 SET raw=$1::jsonb WHERE league_id=$2 AND veo_match_id=$3", [JSON.stringify(original.raw), leagueId, original.veo_match_id]);
  }
}
