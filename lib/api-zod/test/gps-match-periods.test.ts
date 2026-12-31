import test from "node:test";
import assert from "node:assert/strict";
import { matchPeriodRows } from "../src/gpsMatchRows";

const row = (splitName: string, minsPlayed: number | null, distanceKm: number, topSpeedMs = 5) =>
  ({ playerName: "A.Player", splitName, minsPlayed, distanceKm, topSpeedMs, distancePerMinMm: 999 });

test("thirds build the total and the all/game row is ignored", () => {
  const [total, ...periods] = matchPeriodRows([row("game", 90, 9, 9), row("1st.third", 30, 3), row("2nd.third", 30, 2, 7), row("3rd.third", 10, 1)]);
  assert.equal(total.splitName, "game");
  assert.equal(total.minsPlayed, 70);
  assert.equal(total.distanceKm, 6);
  assert.equal(total.topSpeedMs, 7);
  assert.equal(total.distancePerMinMm, 6000 / 70);
  assert.equal(periods.length, 3);
});
test("halves work without an all row, and a lone all row is kept", () => {
  assert.equal(matchPeriodRows([row("1st.half", 40, 4), row("2nd.half", 45, 5)])[0].distanceKm, 9);
  assert.deepEqual(matchPeriodRows([row("game", 90, 9)]), [row("game", 90, 9)]);
});
test("mixed or repeated periods are rejected", () => {
  assert.throws(() => matchPeriodRows([row("1st.half", 40, 4), row("1st.third", 30, 3)]));
  assert.throws(() => matchPeriodRows([row("1st.third", 30, 3), row("1st.third", 30, 3)]));
});
