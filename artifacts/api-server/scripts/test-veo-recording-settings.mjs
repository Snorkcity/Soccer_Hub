// Development-only regression: synthetic campaigns, recordings and accounts.
// No Veo calls, official fixtures, GPS rows or existing records are changed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../../lib/db/package.json", import.meta.url));
const { Client } = require("pg");
const db = new Client({ connectionString: process.env.DEV_DATABASE_URL });
const unique = `synthetic-veo-settings-${crypto.randomUUID()}`;
const ids = { leagues: [], users: [], recordings: [] };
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
  for (const [i, superadmin] of [true, false, false].entries()) {
    const { rows: [user] } = await db.query(
      "INSERT INTO users(email,name,password_hash,is_superadmin) VALUES($1,'Synthetic Veo check',$2,$3) RETURNING id",
      [`${unique}-${i}@example.invalid`, crypto.randomBytes(32).toString("hex"), superadmin]);
    ids.users.push(user.id);
    if (!superadmin) await db.query(
      "INSERT INTO user_league_access(user_id,league_id,role,modules,season_modules,club) VALUES($1,$2,'viewer',$3::jsonb,$4::jsonb,$5)",
      [user.id, leagueId, JSON.stringify(i === 1 ? ["veo"] : ["veo", "data-entry"]),
        JSON.stringify({ "2027": i === 1 ? ["veo"] : ["veo", "data-entry"] }), i === 1 ? "Synthetic club" : "Other club"]);
  }
  const session = cookieFor(ids.users[0]);
  const api = async (path, data, user = 0, expected = 200) => {
    const response = await fetch(`http://127.0.0.1:80/api${path}`, {
      method: data ? "PATCH" : "GET",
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
  assert.equal((await api(`/veo/player-season?leagueId=${leagueId}&year=2027&recordingType=training_game`))
    .players.find(p => p.identity.rosterPlayerId === rosterIds[1]).matchCount, 1);
  const seasonEvents = await api(`/veo/season?leagueId=${leagueId}&recordingType=training_game`);
  assert.deepEqual(seasonEvents.matches.map(m => m.id), [ids.recordings[0]]);
  const otherTypes = await api(`/veo/season?leagueId=${leagueId}&recordingType=competitive`);
  assert.deepEqual(otherTypes.matches.map(m => m.id), [ids.recordings[1]]);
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
