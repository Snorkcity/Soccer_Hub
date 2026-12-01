// Development-only regression: synthetic campaigns, recordings and accounts.
// No Veo calls, official fixtures or existing records are changed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { checkPlayerSources } from "./player-source-checks.mjs";
import { checkGoalEntry } from "./goal-entry-checks.mjs";
const require = createRequire(new URL("../../../lib/db/package.json", import.meta.url));
const { Client } = require("pg");
const db = new Client({ connectionString: process.env.DEV_DATABASE_URL });
const unique = `synthetic-veo-settings-${crypto.randomUUID()}`;
const ids = { leagues: [], users: [], recordings: [], teams: [] };
let browser;
const source = {
  crossMatchPlayer: { items: [
    { player_id: "own-one", jersey_number: 1, team_id: "focus-team", stats: [{ type: "football_passes_total", value: 12 }] },
    { player_id: "own-two", jersey_number: 2, team_id: "focus-team", stats: [{ type: "football_passes_total", value: 5 }] },
    { player_id: "opponent-one", jersey_number: 1, team_id: "opponent-team", stats: [{ type: "football_passes_total", value: 99 }] },
  ] },
  physicalMetrics: [
    { jerseyNumber: 1, teamId: "focus-team", drill: "full match", secondsPlayed: 1200, distance: 1800 },
    { jerseyNumber: 1, teamId: "opponent-team", drill: "full match", secondsPlayed: 1200, distance: 9000 },
    { jerseyNumber: 3, drill: "full match", secondsPlayed: 600, distance: 1000 },
  ],
  matchEvents: { events: [] }, jerseyNumbers: {},
};
const cookieFor = id => {
  const payload = `${Date.now() + 600_000}.${id}`;
  return `${payload}.${crypto.createHmac("sha256", process.env.SESSION_SECRET).update(payload).digest("base64url")}`;
};
try {
  await db.connect();
  for (const suffix of ["Firsts", "U23", "Other club"]) {
    const { rows: [row] } = await db.query("INSERT INTO leagues(name,focus_club) VALUES($1,$2) RETURNING id",
      [`${unique} ${suffix}`, suffix === "Other club" ? "Other club" : "Synthetic club"]);
    ids.leagues.push(row.id);
  }
  const [leagueId, u23Id, otherId] = ids.leagues;
  const seasons = [];
  for (const [league, year] of [[leagueId, "2027"], [u23Id, "2027"], [leagueId, "2026"], [otherId, "2027"]]) {
    const { rows: [row] } = await db.query("INSERT INTO seasons(league_id,year,label) VALUES($1,$2,$3) RETURNING id",
      [league, year, `${unique} ${year}`]);
    seasons.push(row.id);
  }
  const rosterIds = [];
  for (const [i, name] of ["Own Firsts", "Own U23", "Old campaign", "Other club"].entries()) {
    const { rows: [row] } = await db.query(
      "INSERT INTO season_roster(season_id,gps_league_id,player_name,squad,position_code) VALUES($1,$2,$3,$4,'GK') RETURNING id",
      [seasons[i], i === 3 ? otherId : leagueId, name, i === 1 ? "U23" : "1sts"]);
    rosterIds.push(row.id);
  }
  for (let i = 0; i < 3; i++) {
    const uuid = `${unique}-${i}`;
    const { rows: [row] } = await db.query(
      `INSERT INTO veo_matches(league_id,veo_match_id,title,opponent,starts_at,confirmed_source,events,periods,recording_type)
       VALUES($1,$2,$3,'Synthetic opponent','2026-11-28T03:00:00Z',$4::jsonb,$5::jsonb,$6::jsonb,$7) RETURNING id`,
      [leagueId, uuid, `${unique} ${i}`, JSON.stringify({ campaignYear: i === 2 ? "2026" : "2027", clubSlug: "synthetic", teamSlug: "synthetic", teamId: "focus-team" }),
        JSON.stringify([{ event_type: "FootballShot", team: "Own", period_id: 1, period_time_ms: 1000 }]),
        JSON.stringify([{ duration: 1200, own_side: "left" }]), i === 1 ? "competitive" : null]);
    ids.recordings.push(row.id);
    await db.query("INSERT INTO veo_analytics2(league_id,veo_match_id,team_id,status,raw,fetched_at) VALUES($1,$2,'focus-team','complete',$3::jsonb,now())",
      [leagueId, uuid, JSON.stringify(source)]);
  }
  for (const [i, superadmin] of [true, false, false, false].entries()) {
    const { rows: [user] } = await db.query(
      "INSERT INTO users(email,name,password_hash,is_superadmin) VALUES($1,'Synthetic Veo check',$2,$3) RETURNING id",
      [`${unique}-${i}@example.invalid`, crypto.randomBytes(32).toString("hex"), superadmin]);
    ids.users.push(user.id);
    if (!superadmin) await db.query(
      "INSERT INTO user_league_access(user_id,league_id,role,modules,season_modules,club) VALUES($1,$2,'viewer',$3::jsonb,$4::jsonb,$5)",
      [user.id, leagueId, JSON.stringify(i === 1 ? ["veo"] : ["veo", "data-entry"]),
        JSON.stringify({ "2027": i === 1 ? ["veo"] : ["veo", "data-entry"] }), i === 2 ? "Other club" : "Synthetic club"]);
  }
  const session = cookieFor(ids.users[0]);
  const api = async (path, data, user = 0, expected = 200, method = data ? "PATCH" : "GET") => {
    const response = await fetch(`http://127.0.0.1:80/api${path}`, {
      method,
      headers: { cookie: `bufc_session=${cookieFor(ids.users[user])}`, ...(data ? { "content-type": "application/json" } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    const result = await response.json();
    assert.equal(response.status, expected, `${path}: ${JSON.stringify(result)}`);
    return result;
  };
  const params = `leagueId=${leagueId}&veoId=${ids.recordings[0]}&year=2027`;
  const settings = await api(`/veo/recording-settings?${params}`);
  assert.equal((await api(`/veo/recording-settings?${params}`, undefined, 1)).canEdit, false);
  assert.deepEqual(settings.roster.map(p => p.id).sort((a,b) => a-b), rosterIds.slice(0, 2));
  assert.equal(settings.recordingType, "unclassified");
  const match = await api(`/veo/player-match?leagueId=${leagueId}&veoId=${ids.recordings[0]}`);
  const own = match.players.filter(p => p.team.side === "own");
  const opponent = match.players.find(p => p.team.side === "opponent");
  const unassigned = match.players.find(p => p.team.side === "unassigned");
  assert.equal(own.length, 2); assert.ok(opponent); assert.ok(unassigned);
  const write = (extra, user = 0, expected = 200) => api("/veo/recording-settings", {
    leagueId, veoId: ids.recordings[0], year: "2027", ...extra,
  }, user, expected);
  await write({ recordingType: "training_game" });
  await write({ identityKey: own[0].identityKey, rosterPlayerId: rosterIds[0] });
  await write({ identityKey: opponent.identityKey, rosterPlayerId: rosterIds[1] }, 0, 400);
  await write({ identityKey: unassigned.identityKey, rosterPlayerId: rosterIds[1] }, 0, 400);
  await write({ identityKey: own[1].identityKey, rosterPlayerId: rosterIds[0] }, 0, 409);
  for (const badId of rosterIds.slice(2)) await write({ identityKey: own[1].identityKey, rosterPlayerId: badId }, 0, 400);
  await write({ recordingType: "friendly" }, 1, 403);
  await api(`/veo/recording-settings?${params}`, undefined, 2, 404);
  await api(`/veo/player-match?${params}`, undefined, 1);
  await api(`/veo/player-match?${params}`, undefined, 2, 404);
  await api(`/veo/player-match?leagueId=${leagueId}&veoId=${ids.recordings[2]}&year=2027`, undefined, 1, 404);
  await api(`/veo/player-season?leagueId=${leagueId}&year=2027`, undefined, 2, 404);
  await api("/veo/recording-settings", { leagueId, veoId: ids.recordings[2], year: "2027", recordingType: "friendly" }, 1, 404);
  await write({ identityKey: own[0].identityKey, rosterPlayerId: rosterIds[1] });
  const reloaded = await api(`/veo/player-match?leagueId=${leagueId}&veoId=${ids.recordings[0]}`);
  const assigned = reloaded.players.find(p => p.identityKey === own[0].identityKey);
  assert.equal(assigned.identity.rosterPlayerId, rosterIds[1]);
  assert.equal(assigned.metrics.passes, 12);
  assert.equal(reloaded.players.find(p => p.team.side === "opponent").metrics.passes, 99);
  // Updating Veo source payloads cannot erase the independent coach edits.
  await db.query("UPDATE veo_matches SET events=events,roster='{}'::jsonb,stats='{}'::jsonb WHERE id=$1", [ids.recordings[0]]);
  assert.equal((await api(`/veo/recording-settings?${params}`)).assignments[0].rosterPlayerId, rosterIds[1]);
  const season = await api(`/veo/player-season?leagueId=${leagueId}&year=2027&recordingType=training_game`);
  assert.equal(season.totalCount, 1);
  const named = season.players.find(p => p.identity.rosterPlayerId === rosterIds[1]);
  assert.equal(named.totals.passes, 12); assert.equal(named.team.side, "own");
  const secondMatch = await api(`/veo/player-match?leagueId=${leagueId}&veoId=${ids.recordings[1]}`);
  await api("/veo/recording-settings", {
    leagueId, veoId: ids.recordings[1], year: "2027",
    identityKey: secondMatch.players.find(p => p.team.side === "own" && p.identity.jerseyNumber === 1).identityKey,
    rosterPlayerId: rosterIds[1],
  });
  const combined = await api(`/veo/player-season?leagueId=${leagueId}&year=2027`);
  const combinedOwn = combined.players.find(p => p.identity.rosterPlayerId === rosterIds[1]);
  assert.equal(combinedOwn.matchCount, 2);
  assert.equal(combinedOwn.totals.passes, 24);
  assert.equal(combinedOwn.team.side, "own");
  // Team corrections are recording-specific, reversible, and retain raw data.
  await write({ identityKey: own[0].identityKey, teamSide: "opponent" }, 1, 403);
  await write({ identityKey: own[0].identityKey, teamSide: "opponent" }, 2, 404);
  await write({ identityKey: "not-a-row", teamSide: "opponent" }, 0, 400);
  await write({ identityKey: own[0].identityKey, teamSide: "opponent", rosterPlayerId: rosterIds[0] }, 0, 400);
  await write({ identityKey: own[0].identityKey, teamSide: "opponent" });
  const moved = (await api(`/veo/player-match?${params}`)).players.find(p => p.identityKey === own[0].identityKey);
  assert.equal(moved.team.side, "opponent");
  assert.equal(moved.team.attributionStatus, "coach_confirmed");
  assert.equal(moved.team.sourceTeamId, null);
  assert.equal(moved.identity.rosterPlayerId, null);
  assert.equal(moved.identity.hubPlayerId, null);
  assert.equal(moved.metrics.passes, 12);
  await write({ identityKey: own[0].identityKey, rosterPlayerId: rosterIds[1] }, 0, 400);
  assert.equal((await api(`/veo/player-match?leagueId=${leagueId}&veoId=${ids.recordings[1]}`))
    .players.find(p => p.identityKey === own[0].identityKey).team.side, "own");
  const correctedSeason = await api(`/veo/player-season?leagueId=${leagueId}&year=2027`);
  assert.equal(correctedSeason.players.find(p => p.identity.rosterPlayerId === rosterIds[1]).totals.passes, 12);
  const correctedSettings = await api(`/veo/recording-settings?${params}`);
  assert.deepEqual(correctedSettings.teamOverrides, [{ identityKey: own[0].identityKey, side: "opponent" }]);
  await db.query("UPDATE veo_matches SET events=events,roster='{}'::jsonb WHERE id=$1", [ids.recordings[0]]);
  assert.deepEqual((await api(`/veo/recording-settings?${params}`)).teamOverrides, correctedSettings.teamOverrides);
  assert.deepEqual((await db.query("SELECT raw FROM veo_analytics2 WHERE league_id=$1 AND veo_match_id=$2",
    [leagueId, `${unique}-0`])).rows[0].raw, source);
  await write({ identityKey: own[0].identityKey, teamSide: null });
  const restoredPlayer = (await api(`/veo/player-match?${params}`)).players.find(p => p.identityKey === own[0].identityKey);
  assert.equal(restoredPlayer.team.side, "own");
  assert.equal(restoredPlayer.identity.rosterPlayerId, rosterIds[1]);
  assert.deepEqual((await api(`/veo/recording-settings?${params}`)).teamOverrides, []);
  console.log("PASS: opponent correction, own-season exclusion, stable row identity, cross-recording isolation, raw-source retention, permissions and undo.");
  assert.equal((await api(`/veo/player-season?leagueId=${leagueId}&year=2027&recordingType=training_game`))
    .players.find(p => p.identity.rosterPlayerId === rosterIds[1]).matchCount, 1);
  const seasonEvents = await api(`/veo/season?leagueId=${leagueId}&recordingType=training_game`);
  assert.deepEqual(seasonEvents.matches.map(m => m.id), [ids.recordings[0]]);
  const otherTypes = await api(`/veo/season?leagueId=${leagueId}&recordingType=competitive`);
  assert.deepEqual(otherTypes.matches.map(m => m.id), [ids.recordings[1]]);
  // Coach-entered games belong in Season Stats, not in competition standings.
  const { rows: [team] } = await db.query("INSERT INTO teams(name,gender,age_group,analytics_enabled) VALUES($1,'male','senior',true) RETURNING id", [unique]);
  ids.teams.push(team.id);
  const post = (path, data, expected = 200) => api(path, data, 0, expected, "POST");
  const fixture = { teamId: team.id, seasonId: seasons[0], matchDate: "2026/11/28",
    homeTeam: "Synthetic club", awayTeam: "Synthetic opponent", homeGoals: 4, awayGoals: 0 };
  const training = await post("/entry/match", { ...fixture, matchId: "R98-SYN-OPP", matchType: "training_game" }, 201);
  await post("/entry/match", { ...fixture, matchId: "R99-SYN-EXT", awayTeam: "External training opponent", matchType: "friendly" }, 201);
  await post("/entry/match", { ...fixture, matchId: "R1-SYN-OPP", homeGoals: 1, matchType: "competitive" }, 201);
  await post("/entry/match", { ...fixture, matchId: "R100-SYN-OPP", matchType: "other" }, 400);
  await post("/entry/match", { ...fixture, matchId: "R98-SYN-OPP", matchType: "training_game" }, 409);
  const analyticalParams = `teamId=${team.id}&seasonId=${seasons[0]}`;
  const ladder = await api(`/analytics/league-ladder?${analyticalParams}`);
  assert.equal(ladder.length, 2);
  assert.equal(ladder.find(r => r.teamName === "Synthetic club").points, 3);
  assert.equal(ladder.find(r => r.teamName === "Synthetic club").played, 1);
  assert.equal(ladder.find(r => r.teamName === "Synthetic club").goalsFor, 1);
  assert.equal(ladder.find(r => r.teamName === "Synthetic club").form.length, 1);
  const summary = await api(`/analytics/season-summary?${analyticalParams}`);
  assert.equal(summary.matchesPlayed, 3); assert.equal(summary.nonCompetitiveMatches, 2);
  const link = matchId => post("/entry/veo-link", { leagueId, veoId: ids.recordings[0], matchId });
  await api("/entry/veo-link", { leagueId, veoId: ids.recordings[2], matchId: null, year: "2027" }, 3, 403, "POST");
  await api("/entry/veo-link", { leagueId, veoId: ids.recordings[0], matchId: training.belconnenMatchId, year: "2027" }, 2, 404, "POST");
  await link(training.belconnenMatchId);
  await write({ identityKey: own[1].identityKey, rosterPlayerId: rosterIds[0] });
  const appearanceRows = async () => (await db.query("SELECT * FROM league_player_stats WHERE season_id=$1 AND match_id='R98-SYN-OPP' ORDER BY player_name", [seasons[0]])).rows;
  let appearances = await appearanceRows();
  assert.equal(appearances.length, 2);
  assert.deepEqual(appearances.map(r => r.shirt_number).sort(), ["1", "2"]);
  assert.ok(appearances.every(r => r.country === "Synthetic club" && r.started == null && r.mins_played == null && r.appearance === true));
  const sheet = await api(`/entry/player-stats?seasonId=${seasons[0]}&matchId=R98-SYN-OPP&club=Synthetic%20club`);
  assert.equal(sheet.rows.length, 2); assert.ok(sheet.rows.every(r => r.started === null && r.minsPlayed === null));
  assert.equal((await db.query("SELECT count(*)::int as n FROM player_stats WHERE match_id=$1", [training.belconnenMatchId])).rows[0].n, 2);
  await write({ identityKey: own[0].identityKey, teamSide: "opponent" });
  assert.equal((await appearanceRows()).length, 1);
  assert.equal((await appearanceRows())[0].player_name, "Own Firsts");
  await write({ identityKey: own[0].identityKey, teamSide: null });
  assert.equal((await appearanceRows()).length, 2);
  await checkPlayerSources({ db, api, leagueId, otherId, veoId: ids.recordings[0], oldVeoId: ids.recordings[2],
    rosterIds, matchId: training.belconnenMatchId, seasonId: seasons[0], teamId: team.id });
  await checkGoalEntry({ db, api, leagueId, veoId: ids.recordings[0], matchId: training.belconnenMatchId, seasonId: seasons[0], teamId: team.id });
  await post("/entry/goal", { ...fixture, matchId: "R98-SYN-OPP", scorerTeam: "Synthetic club",
    scorer: "Own U23", assist: "Own Firsts", minuteScored: 10 }, 201);
  let leaderboard = await api(`/analytics/player-leaderboard?${analyticalParams}`);
  assert.equal(leaderboard.find(p => p.playerName === "Own U23").goals, 1);
  assert.equal(leaderboard.find(p => p.playerName === "Own Firsts").assists, 1);
  assert.equal(leaderboard.find(p => p.playerName === "Own U23").unknownRoleAppearances, 1);
  const timeline = await api(`/analytics/player-timeline?seasonId=${seasons[0]}&club=Synthetic%20club&player=Own%20U23`);
  assert.equal(timeline.matches.find(m => m.matchId === "R98-SYN-OPP").status, "appearance");
  const profile = await api(`/analytics/opponent-profile?${analyticalParams}&club=Synthetic%20club`);
  assert.equal(profile.record.points, 3);
  await link(training.belconnenMatchId); assert.equal((await appearanceRows()).length, 2);
  await write({ identityKey: own[1].identityKey, rosterPlayerId: null });
  assert.equal((await appearanceRows()).length, 1);
  const coachRow = (await appearanceRows())[0];
  await api(`/entry/player-stat/${coachRow.id}`, { minsPlayed: 35, started: null, appearance: true });
  assert.equal((await appearanceRows())[0].started, null);
  await write({ identityKey: own[0].identityKey, teamSide: "opponent" });
  assert.equal((await appearanceRows())[0].mins_played, 35);
  await write({ identityKey: own[0].identityKey, teamSide: null });
  assert.equal((await appearanceRows())[0].mins_played, 35);
  await api(`/entry/player-stat/${coachRow.id}`, { minsPlayed: 35, started: true, appearance: true });
  await write({ identityKey: own[1].identityKey, rosterPlayerId: rosterIds[0] });
  await link(null);
  appearances = await appearanceRows();
  assert.equal(appearances.length, 1); assert.equal(appearances[0].mins_played, 35);
  assert.equal(appearances[0].veo_match_id, null);
  assert.equal((await db.query("SELECT count(*)::int as n FROM goals WHERE match_id=$1", [training.belconnenMatchId])).rows[0].n, 1);
  await link(training.belconnenMatchId); assert.equal((await appearanceRows()).length, 2);
  await write({ identityKey: own[1].identityKey, rosterPlayerId: null });
  await link(null);
  assert.deepEqual(await api(`/analytics/league-ladder?${analyticalParams}`), ladder);
  console.log("PASS: manual training/friendly creation, duplicate/type validation, normal goals/assists, Veo own-player transfer, unknown roles, repeat linking, clearing, unlinking, coach-edit preservation and ladder isolation.");
  if (process.env.CHECK_TABLET === "1") {
    const { default: puppeteer } = await import("puppeteer-core");
    browser = await puppeteer.launch({
      executablePath: "/nix/store/qa9cnw4v5xkxyip6mb9kxqfq1z4x2dx1-chromium-138.0.7204.100/bin/chromium",
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const page = await browser.newPage();
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.setViewport({ width: 1024, height: 900, hasTouch: true });
    await page.setCookie({ name: "bufc_session", value: session, domain: "127.0.0.1", path: "/" });
    await page.evaluateOnNewDocument(c => {
      localStorage.setItem("bufc.activeLeagueId", String(c.leagueId));
      localStorage.setItem("bufc.activeCampaignYear", "2027");
      localStorage.setItem("bufc.seasonByLeague", JSON.stringify({ [c.leagueId]: c.seasonId }));
    }, { leagueId, seasonId: seasons[0] });
    await page.goto("http://127.0.0.1:80/veo", { waitUntil: "networkidle2" });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Match"));
    await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Match").click());
    await page.waitForSelector('[data-testid="select-recording-type"]');
    await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Players").click());
    await page.waitForSelector('[data-testid^="select-assign-"]');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: "generated-artifacts/tablet/veo-player-assignments.jpg", fullPage: true });
    assert.deepEqual(errors, []);
  }
  await write({ identityKey: own[0].identityKey, rosterPlayerId: null });
  const cleared = await api(`/veo/player-match?leagueId=${leagueId}&veoId=${ids.recordings[0]}`);
  assert.equal(cleared.players.find(p => p.identityKey === own[0].identityKey).identity.identityStatus, "unresolved");
  assert.equal((await api(`/veo/recording-settings?${params}`)).assignments.length, 0);
  console.log("PASS: same-year Firsts/U23 roster, save/correct/clear/reload, refresh preservation, type filters, standalone season totals, opponent isolation, duplicate rejection and permission boundaries.");
} finally {
  await browser?.close();
  if (ids.leagues.length) {
    await db.query("DELETE FROM gps_sessions WHERE league_id=ANY($1::int[])", [ids.leagues]);
    const scope = "(SELECT id FROM seasons WHERE league_id=ANY($1::int[]))";
    await db.query(`DELETE FROM goals WHERE match_id IN (SELECT id FROM matches WHERE season_id IN ${scope})`, [ids.leagues]);
    await db.query(`DELETE FROM player_stats WHERE match_id IN (SELECT id FROM matches WHERE season_id IN ${scope})`, [ids.leagues]);
    await db.query(`DELETE FROM matches WHERE season_id IN ${scope}`, [ids.leagues]);
    await db.query(`DELETE FROM league_goals WHERE season_id IN ${scope}`, [ids.leagues]);
    await db.query(`DELETE FROM league_player_stats WHERE season_id IN ${scope}`, [ids.leagues]);
    await db.query("DELETE FROM players WHERE country='Synthetic club' AND name=ANY($1::text[]) AND NOT EXISTS (SELECT 1 FROM player_stats s WHERE s.player_id=players.id)", [["Own Firsts", "Own U23"]]);
    await db.query("DELETE FROM teams WHERE id=ANY($1::int[])", [ids.teams]);
    await db.query("DELETE FROM veo_analytics2 WHERE league_id=ANY($1::int[])", [ids.leagues]);
    await db.query("DELETE FROM veo_matches WHERE league_id=ANY($1::int[])", [ids.leagues]);
    await db.query("DELETE FROM season_roster WHERE gps_league_id=ANY($1::int[])", [ids.leagues]);
  }
  for (const userId of ids.users) {
    await db.query("DELETE FROM user_activity WHERE user_id=$1", [userId]);
    await db.query("DELETE FROM user_league_access WHERE user_id=$1", [userId]);
    await db.query("DELETE FROM users WHERE id=$1", [userId]);
  }
  if (ids.leagues.length) {
    await db.query("DELETE FROM seasons WHERE league_id=ANY($1::int[])", [ids.leagues]);
    await db.query("DELETE FROM leagues WHERE id=ANY($1::int[])", [ids.leagues]);
  }
  await db.end();
}
