import assert from "node:assert/strict";
import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const output = join(tmpdir(), `veo-goal-player-names-${process.pid}.mjs`);
try {
  await build({ entryPoints: ["src/lib/veoGoalPlayerNames.ts"], outfile: output, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  const { nameVeoGoalSequence } = await import(pathToFileURL(output).href);
  const player = (side, jerseyNumber, hubPlayerName, identityStatus = "resolved") => ({
    team: { side }, identity: { jerseyNumber, hubPlayerName, identityStatus },
  });
  const goal = {
    scoringTeam: "Own", scorerJersey: "09", assistSuggestionJersey: "8",
    lastActionOwn: { team: "Own", jersey: "8" },
    lastActionOpponent: { team: "Opponent", jersey: "9" },
    completedPassCount: 3, officialGoal: { scorer: "Coach-entered name" },
  };
  const rows = [player("own", "9", "A.Striker"), player("own", "8", "B.Passer"), player("opponent", "9", "C.Opponent")];
  const named = nameVeoGoalSequence(goal, rows);
  assert.equal(named.scorerName, "A.Striker");
  assert.equal(named.assistSuggestionName, "B.Passer");
  assert.equal(named.lastActionOwn.playerName, "B.Passer");
  assert.equal(named.lastActionOpponent.playerName, "C.Opponent");
  assert.equal(named.officialGoal.scorer, "Coach-entered name");
  assert.equal(named.completedPassCount, 3);
  assert.equal(goal.scorerName, undefined, "Never mutate stored observations");
  assert.equal(nameVeoGoalSequence(goal, []).scorerName, null, "No other recording fallback");
  assert.equal(nameVeoGoalSequence(goal, [...rows, player("own", "9", "D.Other")]).scorerName, null, "Ambiguous shirts stay unnamed");
  assert.equal(nameVeoGoalSequence(goal, [player("opponent", "9", "Moved opponent")]).scorerName, null, "Team correction excludes opponent from own goal");
  assert.equal(nameVeoGoalSequence(goal, [player("unassigned", "9", "Unknown")]).scorerName, null);
  assert.equal(nameVeoGoalSequence(goal, [player("own", "9", "Ambiguous", "ambiguous")]).scorerName, null);
  assert.equal(nameVeoGoalSequence(goal, [player("own", "9", "Updated surname")]).scorerName, "Updated surname", "Names resolved fresh on every response");
  assert.equal(nameVeoGoalSequence({ ...goal, scoringTeam: null, lastActionOwn: null }, rows).scorerName, null);
  console.log("Veo goal player-name tests passed");
} finally {
  await unlink(output).catch(() => {});
}
