import type { ParseStatus, ShareVisibility } from "@tzp/shared-types";

/**
 * Pure access-control & deduplication policy helpers shared by replayRoutes
 * and automated unit/integration tests.
 */
export function canViewSharedMatch(params: {
  visibility: ShareVisibility;
  isOwner: boolean;
}): boolean {
  if (params.isOwner) return true;
  return params.visibility === "public" || params.visibility === "unlisted";
}

export function canDownloadSharedReplay(params: {
  visibility: ShareVisibility;
  allowReplayDownload: boolean;
  isOwner: boolean;
}): boolean {
  if (params.isOwner) return true;
  return params.visibility !== "private" && params.allowReplayDownload;
}

export function evaluateUploadDeduplication(params: {
  matchExists: boolean;
  parseStatus?: ParseStatus;
  hasCompletedAnalysisForSlotAndLocale: boolean;
}): {
  needsUpload: boolean;
  deduplicated: boolean;
  instantCacheHit: boolean;
} {
  const needsUpload =
    !params.matchExists ||
    params.parseStatus === "UPLOADING" ||
    params.parseStatus === "FAILED";

  const instantCacheHit =
    !needsUpload &&
    params.parseStatus === "PARSED" &&
    params.hasCompletedAnalysisForSlotAndLocale;

  return {
    needsUpload,
    deduplicated: !needsUpload,
    instantCacheHit,
  };
}
