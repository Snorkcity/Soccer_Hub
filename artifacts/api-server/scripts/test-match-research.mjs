import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const temp = await mkdtemp(join(tmpdir(), "match-research-"));
try {
  const file = join(temp, "research.mjs");
  await build({entryPoints:["src/lib/matchResearch.ts"],bundle:true,platform:"node",format:"esm",outfile:file});
  const { buildResearchMatches } = await import(pathToFileURL(file));
  const fixture = (matchId, homeTeam, awayTeam, homeGoals, awayGoals, extra={}) =>
    ({matchId,homeTeam,awayTeam,homeGoals,awayGoals,matchDate:"2027-02-01",matchType:"competitive",...extra});
  const own = (matchId,extra={}) => ({id:11,matchId,opponent:"Rival",matchDate:"2027-02-01",goalsScored:2,goalsConceded:0,matchType:"competitive",playerSourceSettings:null,...extra});
  const roster = (playerName,extra={}) => ({matchId:"R1-FOC-RIV",playerName,club:"Focus",shirtNumber:"9",position:"ST",started:true,appearance:true,minsPlayed:85,borrowed:false,...extra});
  const goal = (scorer,extra={}) => ({matchId:"R1-FOC-RIV",scorerTeam:"Focus",scorer,assist:null,noAssist:false,...extra});
  const base = {
    club:"Focus",focusClub:"Focus",supportsMinutes:true,
    fixtures:[fixture("R1-FOC-RIV","Focus","Rival",2,0)],
    ownMatches:[own("R1-FOC-RIV")],rosters:[roster("Alpha"),roster("Beta",{shirtNumber:"8",started:false,appearance:false,minsPlayed:0})],
    goals:[goal("Alpha")],veoIds:new Set([11]),gpsRounds:new Set(["R1"]),
  };
  let [game] = buildResearchMatches(base);
  assert.equal(game.result,"W");assert.equal(game.homeAway,"H");assert.equal(game.ownMatchRowId,11);
  assert.equal(game.hasVeo,true);assert.equal(game.hasGps,true);assert.equal(game.squadRecorded,true);
  assert.equal(game.goalsComplete,false);assert.equal(game.assistsComplete,false);
  assert.equal(game.players.find(p=>p.name==="Alpha").goals,1);
  assert.equal(game.players.find(p=>p.name==="Beta").goals,null,"Unknown contribution is not zero");
  assert.equal(game.players.find(p=>p.name==="Beta").appearance,false,"Unused squad entry is preserved");
  [game] = buildResearchMatches({...base,goals:[goal("Alpha",{assist:"Supplier"}),goal("OG",{noAssist:true})]});
  assert.equal(game.goalsComplete,true);assert.equal(game.assistsComplete,true);
  assert.equal(game.players.some(p=>p.name==="OG"),false);
  assert.equal(game.players.find(p=>p.name==="Supplier").rosterRecorded,false);
  assert.equal(game.players.find(p=>p.name==="Beta").goals,0,"Complete logging establishes a real zero");
  const opposition = buildResearchMatches({...base,club:"Rival",rosters:[roster("Rival Player",{club:"Rival"})]})[0];
  assert.equal(opposition.homeAway,"A");assert.equal(opposition.result,"L");
  assert.equal(opposition.ownMatchRowId,null);assert.equal(opposition.hasVeo,false);assert.equal(opposition.hasGps,false);
  assert.equal(opposition.players.some(p=>p.name==="Alpha"),false,"Our players never become opposition players");
  [game] = buildResearchMatches({...base,supportsMinutes:false});
  assert.ok(game.players.every(p=>p.started===null&&p.minutesPlayed===null),"Rolling-sub competitions expose no starts/minutes");
  assert.equal(game.players.find(p=>p.name==="Alpha").appearance,true);
  [game] = buildResearchMatches({...base,fixtures:[fixture("R1-FOC-RIV","Focus","Rival",null,null)],ownMatches:[],goals:[]});
  assert.equal(game.scored,null);assert.equal(game.result,null);assert.equal(game.goalsComplete,false);
  const friendly = own("FR2027-RIV-FOC",{id:12,matchType:"friendly",playerSourceSettings:{gpsKey:"explicit-session"}});
  const games = buildResearchMatches({...base,ownMatches:[...base.ownMatches,friendly]});
  assert.equal(games.length,2);assert.equal(games.find(m=>m.matchType==="friendly").hasGps,true);
  assert.equal(buildResearchMatches({...base,club:"Rival",ownMatches:[friendly]}).length,1,"Own orphan friendlies do not enter another club list");
  [game] = buildResearchMatches({...base,fixtures:[fixture("R1-FOC-RIV","Focus","Rival",null,null)]});
  assert.equal(game.scored,2,"A saved score can fill an empty fixture score");
  [game] = buildResearchMatches({...base,rosters:[roster("J.Alpha"),roster("K.Alpha")]});
  assert.ok(game.players.some(p=>p.name==="J.Alpha")&&game.players.some(p=>p.name==="K.Alpha"),"Split names remain distinct");
  const routes = await readFile("src/routes/matchResearch.ts","utf8");
  assert.match(routes,/focusClubForRequest/);assert.match(routes,/eq\(leagueMatchesTable.seasonId, seasonId\)/);
  assert.match(routes,/eq\(veoMatchesTable.leagueId, season.leagueId\)/);
  console.log("PASS match research: results, home/away, completed/partial contributions, squad evidence, own-only private links, friendlies, rolling subs and split names.");
} finally { await rm(temp,{recursive:true,force:true}); }
