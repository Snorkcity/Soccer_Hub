import assert from "node:assert/strict";
import { test } from "node:test";
import { saveMatchReportSnapshot } from "../src/lib/saveMatchReportSnapshot";
import type { FootballMatchReportModel } from "../src/lib/matchReportPptx";
import type { VeoReportStats } from "@workspace/api-client-react";

const video: VeoReportStats = { linked: true, veoId: 42, matchMinutes: 90 };
const model = Object.freeze({
  report: Object.freeze({}),
  matchLabel: "Test fixture", round: "R3", opponent: "Test club",
  matchDate: "2026-05-01", generatedOn: "1 May 2026",
}) as unknown as FootballMatchReportModel;

function setup(fetchVideo: () => Promise<VeoReportStats>) {
  const payloads: Parameters<Parameters<typeof saveMatchReportSnapshot>[0]["save"]>[0][] = [];
  const options = {
    model, leagueId: 7, matchRowId: 12, fetchVideo,
    save: async (payload: typeof payloads[number]) => { payloads.push(payload); },
    isCurrent: () => true,
  };
  return { options, payloads };
}

test("complete saves freeze fetched video with the original match and league", async () => {
  const { options, payloads } = setup(async () => video);
  assert.equal(await saveMatchReportSnapshot(options), "saved");
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].data.veo, video);
  assert.equal(payloads[0].leagueId, 7);
  assert.equal(payloads[0].matchRowId, 12);
  assert.equal(payloads[0].title, "Match Report — R3 v Test club");
  assert.equal(model.veo, undefined, "the source model is not mutated");
});

test("already loaded linked evidence is preserved without another request", async () => {
  const { options, payloads } = setup(async () => { throw new Error("must not fetch"); });
  const frozen = Object.freeze({ ...model, veo: Object.freeze(video) });
  assert.equal(await saveMatchReportSnapshot({ ...options, model: frozen }), "saved");
  assert.equal(payloads[0].data.veo, frozen.veo);
  assert.equal(frozen.veo, video);
});

test("a confirmed unlinked match saves normally without video", async () => {
  const { options, payloads } = setup(async () => ({ linked: false }));
  assert.equal(await saveMatchReportSnapshot(options), "saved");
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].data.veo, undefined);
});

test("fetch failures block saving, and retry can produce a complete save", async () => {
  let attempts = 0;
  const { options, payloads } = setup(async () => {
    if (++attempts === 1) throw new Error("HTTP 503");
    return video;
  });
  assert.equal(await saveMatchReportSnapshot(options), "video-unavailable");
  assert.equal(payloads.length, 0, "fetch failure must never silently save");
  assert.equal(await saveMatchReportSnapshot(options), "saved");
  assert.equal(attempts, 2);
  assert.equal(payloads[0].data.veo, video);
});

test("explicit partial saves work after failure without refetching or backfilling", async () => {
  let attempts = 0;
  const { options, payloads } = setup(async () => { attempts++; throw new Error("offline"); });
  assert.equal(await saveMatchReportSnapshot(options), "video-unavailable");
  assert.equal(await saveMatchReportSnapshot({ ...options, allowWithoutVideo: true }), "saved-without-video");
  assert.equal(attempts, 1);
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].data.veo, undefined);
  await saveMatchReportSnapshot({ ...options, model: { ...model, veo: video } });
  assert.equal(payloads[0].data.veo, undefined, "later evidence must not alter earlier saved data");
});

test("unknown or malformed link status is not treated as confirmed unlinked", async () => {
  const { options, payloads } = setup(async () => ({} as VeoReportStats));
  assert.equal(await saveMatchReportSnapshot(options), "video-unavailable");
  assert.equal(payloads.length, 0);
});

test("changing selection during the fetch cancels saving and stale warnings", async () => {
  for (const fail of [false, true]) {
    let current = true;
    const { options, payloads } = setup(async () => {
      current = false;
      if (fail) throw new Error("offline");
      return video;
    });
    assert.equal(await saveMatchReportSnapshot({ ...options, isCurrent: () => current }), "cancelled");
    assert.equal(payloads.length, 0);
  }
});

test("save failures remain errors for the UI rather than claiming success or missing video", async () => {
  for (const allowWithoutVideo of [false, true]) {
    const { options } = setup(async () => video);
    await assert.rejects(saveMatchReportSnapshot({
      ...options, allowWithoutVideo,
      save: async () => { throw new Error("Save denied"); },
    }), /Save denied/);
  }
});
