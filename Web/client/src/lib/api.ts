import type {
  AgentDeviceDTO,
  BetaProgressSnapshotDTO,
  CoachNoteDTO,
  CoachingOverviewDTO,
  CreateCoachNoteInput,
  DrillTrackerDTO,
  Locale,
  MatchDetailResponseDTO,
  MatchListItemDTO,
  ProfileStatsDTO,
  Sc2ProfileDTO,
  ScoutingReportDTO,
  ScoutingSearchItemDTO,
  UpdateShareInput,
} from "@tzp/shared-types";

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) || "")
  .trim()
  .replace(/\/+$/, "");

/** Build the full Battle.net OAuth2 entry URL (works both behind local Vite proxy and on Vercel). */
export function getBnetLoginUrl(): string {
  return `${API_BASE}/api/v1/auth/bnet`;
}

function getStoredToken(): string | null {
  return localStorage.getItem("tzp_token");
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && !(init.body instanceof FormData) && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const resp = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ message: resp.statusText }));
    throw new Error(errBody.message || errBody.error || `HTTP ${resp.status}`);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  /** Dual Cold-Start Wakeup (Node.js wakes Python parser-service non-blockingly) */
  pingHealth: () =>
    apiFetch<{
      brand: string;
      status: string;
      dbConnected: boolean;
      storageMode: string;
      bnetOAuthEnabled?: boolean;
    }>("/api/v1/health"),

  guestLogin: (characterName: string, preferredLocale: Locale, inviteCode?: string) => {
    let resolvedInvite = inviteCode?.trim().toUpperCase() || "";
    if (!resolvedInvite) {
      try {
        resolvedInvite = (localStorage.getItem("tzp_invite_code") || "").trim().toUpperCase();
      } catch {
        resolvedInvite = "";
      }
    }
    return apiFetch<{
      token: string;
      user: {
        userId: string;
        displayName: string;
        sc2CharacterName: string;
        battleTag?: string | null;
        authProvider: "guest" | "battlenet";
        preferredLocale: Locale;
        betaApproved?: boolean;
        betaInviteCodeUsed?: string | null;
        sc2Profiles?: Sc2ProfileDTO[];
        activeDrill?: DrillTrackerDTO | null;
      };
      inviteRedeemStatus?: "applied" | "invalid" | "none";
    }>("/api/v1/auth/guest", {
      method: "POST",
      body: JSON.stringify({
        characterName,
        preferredLocale,
        ...(resolvedInvite ? { inviteCode: resolvedInvite } : {}),
      }),
    });
  },

  getMe: () =>
    apiFetch<{
      user: {
        userId: string;
        displayName: string;
        sc2CharacterName: string;
        battleTag?: string | null;
        authProvider: "guest" | "battlenet";
        preferredLocale: Locale;
        sc2Profiles?: Sc2ProfileDTO[];
        activeDrill?: DrillTrackerDTO | null;
      } | null;
      bnetOAuthEnabled: boolean;
    }>("/api/v1/auth/me"),

  updatePreferredLocale: (preferredLocale: Locale) =>
    apiFetch<{ preferredLocale: Locale; persisted: boolean }>("/api/v1/auth/preferences", {
      method: "PATCH",
      body: JSON.stringify({ preferredLocale }),
    }),

  getDemoMatch: (locale: Locale) =>
    apiFetch<MatchDetailResponseDTO>(`/api/v1/demo/match?locale=${locale}`),

  uploadInit: (payload: {
    replayHash: string;
    fileSizeBytes: number;
    perspectiveSlot: 1 | 2;
    locale: Locale;
  }) =>
    apiFetch<{
      deduplicated: boolean;
      needsUpload: boolean;
      matchId: string;
      userMatchId: string;
      shareId: string;
      uploadUrl?: string | null;
      storageMode: string;
    }>("/api/v1/replays/upload-init", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  uploadBinaryToUrl: async (uploadUrl: string, file: File) => {
    let targetUrl = uploadUrl;
    if (!API_BASE) {
      try {
        const parsed = new URL(uploadUrl);
        if (parsed.pathname.startsWith("/api/v1/storage/local/")) {
          targetUrl = `${parsed.pathname}${parsed.search}`;
        }
      } catch {
        // Keep original URL if already relative
      }
    }
    const resp = await fetch(targetUrl, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
    if (!resp.ok) throw new Error(`Binary upload failed (${resp.status})`);
  },

  processReplay: (userMatchId: string, locale: Locale, playerName?: string) =>
    apiFetch<{ status: string; userMatchId: string; matchId: string }>(
      `/api/v1/replays/${userMatchId}/process`,
      {
        method: "POST",
        body: JSON.stringify({ locale, playerName }),
      },
    ),

  reanalyzeReplay: (matchOrUserMatchId: string, locale: Locale, playerName?: string) =>
    apiFetch<{
      status: string;
      reanalyzing?: boolean;
      userMatchId?: string;
      matchId?: string;
      isDemo?: boolean;
    }>(`/api/v1/replays/${matchOrUserMatchId}/reanalyze`, {
      method: "POST",
      body: JSON.stringify({ locale, playerName }),
    }),

  listReplays: () => apiFetch<{ items: MatchListItemDTO[]; total: number }>("/api/v1/replays"),

  getMatchDetail: (userMatchId: string, locale: Locale) =>
    apiFetch<MatchDetailResponseDTO>(`/api/v1/replays/${userMatchId}?locale=${locale}`),

  switchCoachLocale: (userMatchId: string, locale: Locale) =>
    apiFetch<{ cached: boolean }>(`/api/v1/replays/${userMatchId}/coach-locale`, {
      method: "POST",
      body: JSON.stringify({ locale }),
    }),

  getSharedMatch: (shareId: string, locale: Locale) =>
    apiFetch<MatchDetailResponseDTO>(`/api/v1/share/${shareId}?locale=${locale}`),

  updateShareSettings: (userMatchId: string, input: UpdateShareInput) =>
    apiFetch<{ share: MatchDetailResponseDTO["userMatch"]["share"] }>(
      `/api/v1/replays/${userMatchId}/share`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),

  getDownloadUrl: (userMatchId: string) =>
    apiFetch<{ downloadUrl: string; filename: string }>(`/api/v1/replays/${userMatchId}/download`),

  createNote: (userMatchId: string, input: CreateCoachNoteInput) =>
    apiFetch<{ note: CoachNoteDTO }>(`/api/v1/replays/${userMatchId}/notes`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  deleteNote: (noteId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/v1/notes/${noteId}`, { method: "DELETE" }),

  getActiveDrill: () => apiFetch<{ drill: DrillTrackerDTO | null }>("/api/v1/drill/active"),

  searchScouting: (q: string, region?: string) => {
    const params = new URLSearchParams({ q });
    if (region && region !== "ALL") params.set("region", region);
    return apiFetch<{
      items: ScoutingSearchItemDTO[];
      source: "sc2pulse_live" | "sc2pulse_cache" | "fallback_degraded";
    }>(`/api/v1/scouting/search?${params.toString()}`);
  },

  getScoutingReport: (characterId: number, name?: string) => {
    const qs = name ? `?name=${encodeURIComponent(name)}` : "";
    return apiFetch<ScoutingReportDTO>(`/api/v1/scouting/character/${characterId}/report${qs}`);
  },

  // --- Phase 3 & 4: Multi-Region/Race Player Stats, Coaching & Device Pairing ---
  getProfileStats: (range = 20, race = "ALL", region = "ALL", locale: Locale = "en") => {
    const params = new URLSearchParams({ range: String(range), race, region, locale });
    return apiFetch<ProfileStatsDTO>(`/api/v1/profile/stats?${params.toString()}`);
  },

  /** DEPLOY-6: Closed Beta Before → After snapshot (requires auth). */
  getBetaSnapshot: (race = "ALL", anonymize = false) => {
    const params = new URLSearchParams({
      race,
      anonymize: anonymize ? "true" : "false",
    });
    return apiFetch<BetaProgressSnapshotDTO>(
      `/api/v1/profile/beta-snapshot?${params.toString()}`,
    );
  },

  getCoachingOverview: (range = 20, shareCode?: string) => {
    const params = new URLSearchParams({ range: String(range) });
    if (shareCode && shareCode.trim()) params.set("shareCode", shareCode.trim());
    return apiFetch<CoachingOverviewDTO>(`/api/v1/coaching/overview?${params.toString()}`);
  },

  getCoachingShareCode: (regenerate = false) =>
    apiFetch<{ coachingShareCode: string }>("/api/v1/coaching/share-code", {
      method: "POST",
      body: JSON.stringify({ regenerate }),
    }),

  syncSc2PulseProfile: (characterName?: string, region?: string) =>
    apiFetch<{
      synced: boolean;
      pulseSynced: boolean;
      source: string;
      claimSummary?: {
        claimedMatches: number;
        mergedGuestUsers: number;
        migratedNotes: number;
        migratedAgentDevices?: number;
        drillMerged: boolean;
        queuedAnalyses: number;
      };
      externalMatchesSynced?: number;
      warnings?: string[];
      stats: ProfileStatsDTO | null;
    }>("/api/v1/profile/sync", {
      method: "POST",
      body: JSON.stringify({ characterName, region }),
    }),

  initAgentPairing: () =>
    apiFetch<{
      code: string;
      expiresAt: string;
      expiresInSec: number;
      scopes: string[];
    }>("/api/v1/auth/agent/pair-init", { method: "POST" }),

  listAgentDevices: () =>
    apiFetch<{ devices: AgentDeviceDTO[] }>("/api/v1/auth/agent/devices"),

  revokeAgentDevice: (tokenId: string) =>
    apiFetch<{ revoked: boolean; tokenId: string }>(
      `/api/v1/auth/agent/tokens/${encodeURIComponent(tokenId)}`,
      { method: "DELETE" },
    ),

  simulateLiveEvent: (payload: {
    state: "IDLE" | "LOADING" | "IN_GAME_PASSIVE" | "POST_GAME";
    opponentName?: string;
    opponentRace?: string;
    opponentType?: "user" | "computer";
    aiDifficulty?: string;
    mapName?: string;
    region?: string;
  }) =>
    apiFetch<{ ok: boolean; simulated: boolean; state: string }>("/api/v1/agent/simulate-live", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
