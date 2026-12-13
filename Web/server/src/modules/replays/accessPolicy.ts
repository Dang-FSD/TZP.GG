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

/**
 * Minimap PNGs inherit the match share ACL (SRV-C03): the owner always may
 * view them; everyone else only for public/unlisted matches.
 */
export function canViewMinimap(params: {
  visibility: ShareVisibility;
  isOwner: boolean;
}): boolean {
  return canViewSharedMatch(params);
}

export const canAccessMinimap = canViewMinimap;
export const canViewMatchAsset = canViewMinimap;

/** Processing states that only count as "in flight" while fresh (SRV-R05). */
export const STALE_PROCESSING_MS = 10 * 60 * 1000;

const PROCESSING_STATUSES = new Set([
  "QUEUED",
  "PARSING",
  "AI_ANALYZING",
  "PARSED_READY",
  "UPLOADING",
]);

/**
 * True when a QUEUED/PARSING/AI_ANALYZING (or PARSED_READY/UPLOADING) record
 * has not been touched for `staleMs` (default 10 minutes) — i.e. the worker
 * that owned it almost certainly died with a server restart.
 */
export function isProcessingStale(params: {
  status?: string | null;
  updatedAt?: Date | string | number | null;
  now?: Date | number;
  staleMs?: number;
}): boolean {
  if (!params.status || !PROCESSING_STATUSES.has(params.status)) return false;
  if (params.updatedAt == null) return false;
  const updatedMs =
    params.updatedAt instanceof Date
      ? params.updatedAt.getTime()
      : typeof params.updatedAt === "number"
        ? params.updatedAt
        : new Date(params.updatedAt).getTime();
  if (Number.isNaN(updatedMs)) return false;
  const nowMs =
    params.now instanceof Date ? params.now.getTime() : (params.now ?? Date.now());
  return nowMs - updatedMs > (params.staleMs ?? STALE_PROCESSING_MS);
}

export const isStaleProcessing = isProcessingStale;
export const isAnalysisStaleByAge = isProcessingStale;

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
  /** True when a QUEUED/PARSING job exceeded the stale threshold (SRV-R05). */
  isStaleProcessing?: boolean;
  staleProcessing?: boolean;
  isStale?: boolean;
}): {
  needsUpload: boolean;
  deduplicated: boolean;
  instantCacheHit: boolean;
} {
  const needsUpload =
    !params.matchExists ||
    params.parseStatus === "UPLOADING" ||
    params.parseStatus === "FAILED" ||
    // Orphaned QUEUED/PARSING jobs (worker died on restart) may be re-driven
    // instead of being deduplicated forever.
    ((params.parseStatus === "QUEUED" || params.parseStatus === "PARSING") &&
      (params.isStaleProcessing ?? params.staleProcessing ?? params.isStale) === true);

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
