import type { createMatchReport, VeoReportStats } from "@workspace/api-client-react";
import type { FootballMatchReportModel } from "./matchReportPptx";

type SavePayload = Parameters<typeof createMatchReport>[0];

/** Only an explicit unlinked response (or the coach's consent) permits missing video. */
export async function saveMatchReportSnapshot({
  model, leagueId, matchRowId, allowWithoutVideo = false,
  fetchVideo, save, isCurrent,
}: {
  model: FootballMatchReportModel;
  leagueId: number;
  matchRowId: number;
  allowWithoutVideo?: boolean;
  fetchVideo: () => Promise<VeoReportStats>;
  save: (payload: SavePayload) => Promise<unknown>;
  isCurrent: () => boolean;
}): Promise<"saved" | "saved-without-video" | "video-unavailable" | "cancelled"> {
  let veo = allowWithoutVideo ? undefined : model.veo;
  if (!allowWithoutVideo && veo == null) {
    try {
      const fresh = await fetchVideo();
      if (fresh.linked === true) veo = fresh;
      else if (fresh.linked !== false) throw new Error("Video link status unavailable");
    } catch {
      return isCurrent() ? "video-unavailable" : "cancelled";
    }
  }
  // A match/campaign change while fetching must not save into the new context.
  if (!isCurrent()) return "cancelled";
  await save({
    leagueId,
    matchRowId,
    title: `Match Report — ${model.round} v ${model.opponent}`,
    round: model.round,
    opponent: model.opponent,
    matchDate: model.matchDate ?? undefined,
    data: { ...model, veo } as unknown as Record<string, unknown>,
  });
  return allowWithoutVideo ? "saved-without-video" : "saved";
}
