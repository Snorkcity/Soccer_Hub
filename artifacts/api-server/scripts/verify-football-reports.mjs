// Saved development evidence only. No Veo fetches, emails, or report mutations.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
const { Pool } = createRequire(import.meta.resolve("@workspace/db"))("pg");
if (!process.env.DEV_DATABASE_URL || process.env.NODE_ENV === "production") throw new Error("Development only");
const pool = new Pool({ connectionString: process.env.DEV_DATABASE_URL });
try {
  const { rows: [admin] } = await pool.query("SELECT id FROM users WHERE is_superadmin=true ORDER BY id LIMIT 1");
  assert.ok(admin, "Existing development admin required");
  const payload = `${Date.now() + 600_000}.${admin.id}`;
  const cookie = `${payload}.${crypto.createHmac("sha256", process.env.SESSION_SECRET).update(payload).digest("base64url")}`;
  const get = async path => {
    const response = await fetch(`http://localhost:80/api${path}`, { headers: { Cookie: `bufc_session=${cookie}` } });
    assert.equal(response.status, 200, `${path}: ${response.status}`);
    return response.json();
  };
  const { rows } = await pool.query(`SELECT v.id, v.league_id, v.match_id, v.opponent, v.starts_at, m.team_id, m.season_id, s.year
    FROM veo_matches v JOIN matches m ON m.id=v.match_id JOIN seasons s ON s.id=m.season_id
    WHERE v.removed_at IS NULL AND v.events IS NOT NULL ORDER BY v.starts_at DESC NULLS LAST LIMIT 3`);
  assert.ok(rows.length, "Saved linked recordings required");
  await fs.mkdir("generated-artifacts/football-evidence", { recursive: true });
  for (const [i, row] of rows.entries()) {
    const veo = await get(`/veo/report-stats?leagueId=${row.league_id}&matchRowId=${row.match_id}`);
    assert.equal(veo.linked, true);
    if (veo.overview) for (const badge of [...veo.overview.attacking, ...veo.overview.defending, ...veo.overview.distribution]) {
      if (!badge.breakdown) continue;
      assert.ok(badge.breakdown.players.every(p => typeof p.key === "string" && Number.isFinite(p.value)));
      if (badge.breakdown.unassigned != null) assert.ok(badge.breakdown.unassigned >= 0);
    }
    const report = await get(`/analytics/match-report?teamId=${row.team_id}&seasonId=${row.season_id}&matchRowId=${row.match_id}`);
    const model = { report, veo, matchLabel: report.header.matchLabel, round: "Verified", opponent: row.opponent,
      matchDate: row.starts_at, generatedOn: "Development verification" };
    await fs.writeFile(`generated-artifacts/football-evidence/live-${i}.json`, JSON.stringify(model));
    for (const recordingType of ["competitive", "friendly", "training_game", "unclassified"]) {
      const season = await get(`/veo/season-football?leagueId=${row.league_id}&year=${row.year}&seasonId=${row.season_id}&teamId=${row.team_id}&recordingType=${recordingType}`);
      assert.ok(Array.isArray(season.players));
      for (const player of season.players) for (const metric of player.metrics) {
        assert.ok(metric.observedMatches <= season.totalMatches, "Per-metric denominator cannot exceed scoped matches");
        assert.ok(!["minutesPlayed", "starts", "per90"].includes(metric.key));
      }
      console.log(`API scope ${i + 1} ${recordingType}: ${season.totalMatches} matches, ${season.players.length} player identities`);
    }
  }
  const { rows: saved } = await pool.query("SELECT data FROM match_reports ORDER BY id DESC LIMIT 1");
  if (saved[0]) await fs.writeFile("generated-artifacts/football-evidence/saved.json", JSON.stringify(saved[0].data));
  console.log(`PASS ${rows.length} representative saved recordings and scoped season APIs; deck inputs saved locally.`);
} finally { await pool.end(); }
