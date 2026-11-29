import assert from "node:assert/strict";
import { build } from "esbuild";
const result = await build({ stdin: { contents: `
export * from "./artifacts/api-server/src/lib/veoReportOverview";
export * from "./artifacts/api-server/src/lib/veoAnalytics2Parser";
export * from "./artifacts/api-server/src/lib/veoPassProgression";
export * from "./artifacts/api-server/src/lib/footballSeasonEvidence";
export * from "./artifacts/api-server/src/lib/footballSeasonScope";
`, resolveDir: process.cwd() }, bundle: true, platform: "node", format: "esm", write: false });
const { buildVeoReportOverview, parseAnalytics2Bundle, aggregateSeason, seasonKey, computeVeoPassProgression, aggregateFootballSeason, unlinkedFootballRecordingBelongsToTeam: belongs } =
  await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
const periods = [{ own_side: "right" }];
const raw = {
  crossMatchPlayer: { items: [{ team_id: "own", player_id: "p4", jersey_number: 4,
    known_name: "Resolved Player", stats: [
      { type: "football_interception_total", value: 30 },
      { type: "football_duel_total", value: 12 },
      { type: "football_goal_total", value: 9 }, { type: "football_assist_total", value: 8 },
    ] }] },
  matchEvents: { events: [
    { id: "pass", eventType: "pass", team: "Own", outcome: 1, playerJersey: null },
    ...Array.from({ length: 39 }, (_, i) => ({ id: `i${i}`, eventType: "FootballInterception",
      team: "Own", playerJersey: i < 30 ? 4 : null })),
    ...Array.from({ length: 15 }, (_, i) => ({ id: `oi${i}`, eventType: "FootballInterception",
      team: "Opponent", playerJersey: 4 })),
  ] },
};
const parsed = parseAnalytics2Bundle(raw, null, { focusTeamId: "own", focusTeamName: "Club", opponentTeamName: "Other" });
const players = parsed.players;
const own = players.find(p => p.identity.veoPlayerId === "p4");
assert.equal(own.metrics.duels, 12);
assert.equal(own.unknownMetrics.football_duel_total, undefined);
const facts = { goals: 2, opponentGoals: 1, assists: 1, goalsComplete: true, assistsComplete: false,
  players: [{ key: "own:veo:p4", name: "Confirmed Name", linkedIdentity: true, appearance: true, goals: 1, assists: 1 }] };
const overview = buildVeoReportOverview({ source: { status: "complete", raw, teamId: "own" },
  periods, focusClub: "Club", opponent: "Other", veoMatchId: "m1", players, facts,
  identities: new Map([["own:4", { key: "own:veo:p4", name: "Resolved Player", linkedIdentity: true }]]),
  progression: computeVeoPassProgression({ status: "complete", matchEvents: raw.matchEvents }, periods),
  officialGoals: 2, possession: null });
const interception = overview.defending.find(b => b.key === "interceptions");
assert.equal(interception.value, 30, "summary stays 30, never raw 39");
assert.equal(interception.opponent.value, 15);
assert.equal(interception.opponent.source, "Veo raw events");
assert.equal(interception.breakdown.eventTotal, 39);
assert.equal(interception.breakdown.unassigned, 9);
assert.equal(interception.breakdown.players.reduce((s, p) => s + p.value, 0), 30);
assert.equal(overview.attacking[0].value, 2, "Hub score wins over Veo 9");
assert.equal(overview.attacking[0].breakdown.unassigned, 1, "own goal / unresolved scorer visible");
assert.equal(overview.attacking[1].value, 1, "Hub assist wins over Veo 8");
assert.equal(overview.distribution[0].breakdown.unassigned, 1, "shirtless pass excluded from player list");
assert.equal(overview.distribution[0].breakdown.players.length, 0);
assert.notEqual(seasonKey(own, "m1", 0), seasonKey(players.find(p => p.team.side === "opponent"), "m1", 0));
const shirtOnly = structuredClone(own);
shirtOnly.identity.veoPlayerId = null;
assert.notEqual(seasonKey(shirtOnly, "m1", 0), seasonKey(shirtOnly, "m2", 0), "same shirt stays match scoped");
const duelSeason = aggregateSeason([{ veoMatchId: "m1", players: [own], available: true },
  { veoMatchId: "m2", players: [own], available: true }]);
assert.equal(duelSeason[0].totals.duels, 24, "duels aggregate as a recognised metric");
const record = { key: "hub:1", opponent: "Other", date: "2026-08-01", facts,
  badges: [...overview.attacking, ...overview.defending, ...overview.distribution] };
const second = structuredClone(record);
second.key = "hub:2";
second.facts.players[0].appearance = null;
second.badges.find(b => b.key === "interceptions").breakdown.players[0].value = 10;
const season = aggregateFootballSeason([record, second]);
const player = season.players.find(p => p.key === "own:veo:p4");
assert.equal(player.metrics.find(m => m.key === "interceptions").value, 40);
assert.equal(player.metrics.find(m => m.key === "interceptions").observedMatches, 2);
assert.equal(player.metrics.find(m => m.key === "interceptions").perAppearance, null, "unknown appearance never inferred");
const one = aggregateFootballSeason([record]).players.find(p => p.key === "own:veo:p4");
assert.equal(one.metrics.find(m => m.key === "interceptions").perAppearance, 30);
assert.ok(!("minutesPlayed" in one) && !("starts" in one), "appearance-only contract");
const averageRecord = (key, value, samples) => ({ key, date: null, opponent: null,
  passSamples: new Map([["own:veo:p4", { located: samples, finalThirdEntries: 0 }]]),
  badges: [{ key: "averageLengthMetres", label: "Average pass length (m)", value, source: "Veo pass events",
    breakdown: { players: [{ key: "own:veo:p4", name: "Player", value, linkedIdentity: true }] } }] });
const weightedAverage = aggregateFootballSeason([averageRecord("m1", 10, 2), averageRecord("m2", 20, 6)]).players[0].metrics[0];
assert.equal(weightedAverage.value, 17.5, "Average lengths weighted by real pass denominator");
assert.equal(weightedAverage.perAppearance, null, "Average lengths never divided by appearances");
const proof = [{ teamId: 1, sourceTeamId: "source-a", campaignYear: "2026" },
  { teamId: 2, sourceTeamId: "source-b", campaignYear: "2026" }];
assert.equal(belongs({ teamId: "source-a", campaignYear: "2026" }, 1, "2026", proof), true);
assert.equal(belongs({ teamId: "source-a", campaignYear: "2026" }, 2, "2026", proof), false);
assert.equal(belongs({ teamId: "source-a", campaignYear: "2026" }, 999, "2026", proof), false);
assert.equal(belongs({ teamId: "source-a", campaignYear: "2027" }, 1, "2026", proof), false);
assert.equal(belongs(null, 1, "2026", proof), false);
assert.equal(belongs({ teamId: "unknown", campaignYear: "2026" }, 1, "2026", proof), false);
assert.equal(belongs({ teamId: "source-a", campaignYear: "2026" }, 1, "2026",
  [...proof, { teamId: 2, sourceTeamId: "source-a", campaignYear: "2026" }]), false, "Shared provider source cannot prove one Hub team's ownership");
const legacy = JSON.parse(JSON.stringify(overview));
legacy.attacking.forEach(b => { delete b.breakdown; delete b.opponent; });
assert.ok(legacy.attacking[0].value === 2);
console.log("PASS football evidence: 30 summary / 39 raw / 9 unassigned; opponent event-only coverage; confirmed Hub precedence; safe identities; recognised duels; observed-match rates; legacy snapshot.");
