import mongoose from "mongoose";
import { nanoid } from "nanoid";
import { ANALYSIS_SCHEMA_VERSION, type Race } from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { env, hasBnetOAuthConfig } from "../../config/env.js";
import { CoachNoteModel } from "../../models/CoachNote.js";
import { MatchModel } from "../../models/Match.js";
import { ReplayAnalysisModel } from "../../models/ReplayAnalysis.js";
import {
  UserModel,
  type IExternalLadderMatch,
  type IRaceRankEntry,
  type ISc2Profile,
  type IUser,
} from "../../models/User.js";
import { UserMatchModel } from "../../models/UserMatch.js";
import { emitProfileStatsUpdated } from "../../realtime/socket.js";
import { enqueueReplayProcessing } from "../replays/analysisWorker.js";
import { searchSc2PulseCharacters } from "../scouting/scoutingService.js";
import { computeUserProfileStats } from "./profileStatsService.js";

/**
 * Normalize an SC2 character name or BattleTag for reliable case-insensitive matching:
 * - Strips leading clan tags like `[CLAN]`, `<CLAN>`, `&lt;CLAN&gt;`
 * - Strips BattleTag discriminator suffix `#12345`
 * - Trims and lowercases
 */
export function normalizeSc2Name(raw: string | null | undefined): string {
  if (!raw) return "";
  let s = String(raw).trim();
  s = s.replace(/^(?:\s*(?:\[[^\]]+\]|<[^>]+>|&lt;[^&]+&gt;)\s*)+/g, "");
  s = s.replace(/#\d+$/, "");
  return s.trim().toLowerCase();
}

function regionCodeToId(region: string): number {
  switch (region.toUpperCase()) {
    case "EU":
      return 2;
    case "KR":
      return 3;
    case "CN":
      return 5;
    default:
      return 1;
  }
}

function normalizeDecision(raw: unknown): "Win" | "Loss" | "Tie" | "Unknown" {
  const s = String(raw || "").trim().toUpperCase();
  if (s === "WIN" || s === "VICTORY" || s === "1") return "Win";
  if (s === "LOSS" || s === "DEFEAT" || s === "2") return "Loss";
  if (s === "TIE" || s === "DRAW") return "Tie";
  return "Unknown";
}

function collectNormalizedAliases(user: IUser): Set<string> {
  const set = new Set<string>();
  const add = (val?: string | null) => {
    const norm = normalizeSc2Name(val);
    if (norm.length >= 2) {
      set.add(norm);
    }
  };
  add(user.sc2CharacterName);
  add(user.battleTag);
  add(user.displayName);
  for (const p of user.sc2Profiles ?? []) {
    add(p.characterName);
  }
  return set;
}

export interface ClaimAndMergeResult {
  claimedMatches: number;
  mergedGuestUsers: number;
  migratedNotes: number;
  migratedAgentDevices: number;
  drillMerged: boolean;
  queuedAnalyses: number;
}

/**
 * Auto-Claims all parsed `matches` in MongoDB matching the user's normalized SC2 character name(s),
 * merges any previous Guest/Dev account's `user_matches`, `coach_notes`, `activeDrill`, and `agentTokens`,
 * and re-queues missing/stale/stuck v2.0 replay analyses for the user's preferred locale.
 */
export async function claimMatchesAndMergeGuest(userId: string): Promise<ClaimAndMergeResult> {
  const result: ClaimAndMergeResult = {
    claimedMatches: 0,
    mergedGuestUsers: 0,
    migratedNotes: 0,
    migratedAgentDevices: 0,
    drillMerged: false,
    queuedAnalyses: 0,
  };

  if (!isDbConnected() || !mongoose.isValidObjectId(userId)) {
    return result;
  }

  const user = await UserModel.findById(userId);
  if (!user) return result;

  const aliasNorms = collectNormalizedAliases(user);
  if (aliasNorms.size === 0) return result;

  // 1. Merge any legacy Guest/Dev accounts whose normalized character name matches
  const candidateGuests = await UserModel.find({
    _id: { $ne: user._id },
    authProvider: "guest",
  });

  const matchingGuests = candidateGuests.filter(
    (g) =>
      aliasNorms.has(normalizeSc2Name(g.sc2CharacterName)) ||
      aliasNorms.has(normalizeSc2Name(g.displayName)),
  );

  let newActiveDrill = user.activeDrill;
  let drillChanged = false;
  const tokensToPush: IUser["agentTokens"] = [];
  const existingHashes = new Set((user.agentTokens ?? []).map((t) => t.tokenHash));

  for (const guest of matchingGuests) {
    result.mergedGuestUsers += 1;
    const guestUserMatches = await UserMatchModel.find({ userId: guest._id });

    for (const gum of guestUserMatches) {
      const existing = await UserMatchModel.findOne({
        userId: user._id,
        matchId: gum.matchId,
      });

      if (!existing) {
        gum.userId = user._id as mongoose.Types.ObjectId;
        await gum.save();
        result.claimedMatches += 1;
      } else {
        // Re-point any CoachNotes from the duplicate guest UserMatch to the Battle.net UserMatch
        const noteRes = await CoachNoteModel.updateMany(
          { userMatchId: gum._id },
          { $set: { userMatchId: existing._id } },
        );
        result.migratedNotes += noteRes.modifiedCount ?? 0;
        await UserMatchModel.deleteOne({ _id: gum._id });
      }
    }

    // Merge activeDrill if Battle.net account has none (or fewer completed games)
    const userDrillGames = newActiveDrill?.history?.length ?? 0;
    const guestDrillGames = guest.activeDrill?.history?.length ?? 0;
    if (
      guest.activeDrill?.metricKey &&
      (!newActiveDrill?.metricKey || guestDrillGames > userDrillGames)
    ) {
      newActiveDrill = guest.activeDrill;
      drillChanged = true;
      result.drillMerged = true;
    }

    // Migrate active (non-revoked) Local Desktop Agent tokens from Guest to Battle.net account
    const guestActiveTokens = (guest.agentTokens ?? []).filter((t) => !t.revokedAt);
    if (guestActiveTokens.length > 0) {
      const now = new Date();
      for (const tok of guestActiveTokens) {
        if (!existingHashes.has(tok.tokenHash)) {
          tokensToPush.push({
            tokenId: tok.tokenId,
            deviceName: tok.deviceName,
            tokenHash: tok.tokenHash,
            scopes: tok.scopes,
            status: tok.status,
            lastSeenAt: tok.lastSeenAt,
            createdAt: tok.createdAt,
          });
          existingHashes.add(tok.tokenHash);
          result.migratedAgentDevices += 1;
        }
      }
      // Atomically mark guest tokens revoked so agentAuth resolves uniquely to Battle.net user
      await UserModel.updateOne(
        { _id: guest._id },
        {
          $set: {
            "agentTokens.$[active].revokedAt": now,
            "agentTokens.$[active].status": "OFFLINE",
          },
        },
        { arrayFilters: [{ "active.revokedAt": { $exists: false } }] },
      );
    }
  }

  if (drillChanged || tokensToPush.length > 0) {
    const updateDoc: Record<string, unknown> = {};
    if (drillChanged && newActiveDrill) {
      updateDoc.$set = { activeDrill: newActiveDrill };
    }
    if (tokensToPush.length > 0) {
      updateDoc.$push = { agentTokens: { $each: tokensToPush } };
    }
    await UserModel.updateOne({ _id: user._id }, updateDoc);
  }

  // 2. Scan ALL parsed `matches` in MongoDB and compare using normalized SC2 names
  //    (strips `[CLAN]` tags & `#1234` discriminators, case-insensitive)
  const parsedMatches = await MatchModel.find({ parseStatus: "PARSED" });
  const preferredLocale = user.preferredLocale || "vi";

  for (const match of parsedMatches) {
    const matchedPlayer = match.players.find((p) => aliasNorms.has(normalizeSc2Name(p.name)));
    if (!matchedPlayer) continue;

    const slot = matchedPlayer.slotId === 2 ? (2 as const) : (1 as const);
    let userMatch = await UserMatchModel.findOne({
      userId: user._id,
      matchId: match._id,
    });

    if (!userMatch) {
      userMatch = await UserMatchModel.create({
        userId: user._id,
        matchId: match._id,
        perspectivePlayerSlot: slot,
        preferredLocale,
        source: "manual_web",
        share: {
          shareId: nanoid(10),
          visibility: "unlisted",
          allowReplayDownload: true,
        },
      });
      result.claimedMatches += 1;
    } else if (userMatch.perspectivePlayerSlot !== slot) {
      userMatch.perspectivePlayerSlot = slot;
      await userMatch.save();
    }

    // Ensure a fresh COMPLETED v2.0 analysis (with split Macro/Micro ranks) exists for this slot & locale
    const existingPreferred = await ReplayAnalysisModel.findOne({
      matchId: match._id,
      perspectivePlayerSlot: slot,
      locale: preferredLocale,
    }).lean();

    const isFreshV2Completed =
      existingPreferred?.status === "COMPLETED" &&
      existingPreferred.schemaVersion === ANALYSIS_SCHEMA_VERSION &&
      Boolean(existingPreferred.deterministicSummary?.estimated_performance_rank?.macro_rank) &&
      Boolean(existingPreferred.deterministicSummary?.estimated_performance_rank?.micro_rank);

    const isRecentlyInProgress =
      (existingPreferred?.status === "QUEUED" || existingPreferred?.status === "AI_ANALYZING") &&
      existingPreferred.updatedAt &&
      Date.now() - new Date(existingPreferred.updatedAt).getTime() < 90_000;

    if (!isFreshV2Completed && !isRecentlyInProgress) {
      enqueueReplayProcessing({
        userId: String(user._id),
        userMatchId: String(userMatch._id),
        matchId: String(match._id),
        perspectiveSlot: slot,
        playerNameHint: matchedPlayer.name,
        locale: preferredLocale,
        forceReanalyze: Boolean(existingPreferred),
      });
      result.queuedAnalyses += 1;
    }
  }

  return result;
}

/** Obtain a short-lived Battle.net OAuth2 client_credentials token for Blizzard SC2 Profile API. */
async function getBlizzardClientToken(): Promise<{ token: string | null; warning?: string }> {
  if (!hasBnetOAuthConfig) {
    return {
      token: null,
      warning: "Chưa cấu hình BNET_CLIENT_ID / BNET_CLIENT_SECRET để gọi Blizzard Match History API.",
    };
  }
  try {
    const basic = Buffer.from(`${env.BNET_CLIENT_ID}:${env.BNET_CLIENT_SECRET}`).toString("base64");
    const resp = await fetch("https://oauth.battle.net/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ grant_type: "client_credentials" }),
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) {
      const msg = `Blizzard OAuth token failed (HTTP ${resp.status})`;
      console.warn(`[TZP.GG Sync] ${msg}`);
      return { token: null, warning: msg };
    }
    const json = (await resp.json()) as { access_token?: string };
    if (!json.access_token) {
      return { token: null, warning: "Blizzard OAuth response did not contain access_token." };
    }
    return { token: json.access_token };
  } catch (err) {
    const msg = `Không kết nối được Blizzard OAuth API: ${err instanceof Error ? err.message : String(err)}`;
    console.warn(`[TZP.GG Sync] ${msg}`);
    return { token: null, warning: msg };
  }
}

function mapRegionIdToCode(regionId: number): "US" | "EU" | "KR" | "CN" {
  switch (regionId) {
    case 2:
      return "EU";
    case 3:
      return "KR";
    case 5:
      return "CN";
    default:
      return "US";
  }
}

function normalizeRaceName(raw: unknown): Race {
  const s = String(raw || "").trim().toLowerCase();
  if (s.startsWith("terran") || s === "t") return "Terran";
  if (s.startsWith("zerg") || s === "z") return "Zerg";
  if (s.startsWith("protoss") || s === "p") return "Protoss";
  return "Random";
}

function formatBlizzardLeague(leagueName?: string | null, tierNum?: number | null): string | undefined {
  if (!leagueName) return undefined;
  const norm = leagueName.trim().toUpperCase();
  const titleMap: Record<string, string> = {
    BRONZE: "Bronze",
    SILVER: "Silver",
    GOLD: "Gold",
    PLATINUM: "Platinum",
    DIAMOND: "Diamond",
    MASTER: "Master",
    GRANDMASTER: "Grandmaster",
  };
  const base = titleMap[norm];
  if (!base) return leagueName;
  if (base === "Grandmaster") return "Grandmaster";
  if (tierNum && tierNum >= 1 && tierNum <= 3) return `${base} ${tierNum}`;
  return base;
}

function pulseLeagueTypeToName(leagueType?: number | null, tierType?: number | null): string | undefined {
  const map: Record<number, string> = {
    0: "Bronze",
    1: "Silver",
    2: "Gold",
    3: "Platinum",
    4: "Diamond",
    5: "Master",
    6: "Grandmaster",
  };
  if (leagueType === undefined || leagueType === null) return undefined;
  const base = map[leagueType];
  if (!base) return undefined;
  if (base === "Grandmaster") return "Grandmaster";
  // SC2 Pulse tierType is 0-indexed (0 = Tier 1, 1 = Tier 2, 2 = Tier 3)
  if (tierType !== undefined && tierType !== null && tierType >= 0 && tierType <= 2) {
    return `${base} ${tierType + 1}`;
  }
  return base;
}

/**
 * Discover all SC2 profiles across US (1), EU (2), KR (3) for a Battle.net accountId.
 */
async function discoverAllBlizzardProfiles(
  accessToken: string,
  bnetId: string,
  fallbackCharName: string,
): Promise<{ profiles: ISc2Profile[]; warnings: string[] }> {
  const warnings: string[] = [];
  const discovered: ISc2Profile[] = [];
  const seen = new Set<string>();

  for (const host of ["us", "eu", "kr"] as const) {
    try {
      const resp = await fetch(
        `https://${host}.api.blizzard.com/sc2/player/${encodeURIComponent(bnetId)}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(6000),
        },
      );
      if (!resp.ok) continue;
      const raw = (await resp.json()) as Array<{
        name?: string;
        profileId?: string;
        regionId?: number;
        realmId?: number;
      }>;
      if (!Array.isArray(raw)) continue;
      for (const item of raw) {
        if (!item.profileId) continue;
        const reg = mapRegionIdToCode(Number(item.regionId || 1));
        const realm = Number(item.realmId || 1);
        const key = `${reg}:${realm}:${item.profileId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        discovered.push({
          region: reg,
          realm,
          profileId: String(item.profileId),
          characterName: item.name || fallbackCharName,
          mainRace: "Random",
          raceRanks: [],
          lastSyncedAt: new Date(),
        });
      }
      // Blizzard /sc2/player/:id on any regional host already returns all regions for the account
      if (discovered.length > 0) break;
    } catch (err) {
      warnings.push(
        `Không quét được danh sách server Battle.net (${host.toUpperCase()}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  return { profiles: discovered, warnings };
}

/**
 * Fetch per-race 1v1 MMR, League, Wins & Losses for a single SC2 Profile using:
 * 1) Blizzard Ladder Summary + Ladder Detail API (authoritative for US/EU/KR)
 * 2) SC2 Pulse `/character/{id}/common?queue=LOTV_1V1` (exact MMR + peak MMR per race)
 */
async function enrichProfileRaceRanks(
  profile: ISc2Profile,
  accessToken: string | null,
): Promise<{ profile: ISc2Profile; warnings: string[] }> {
  const warnings: string[] = [];
  const byRace = new Map<Race, IRaceRankEntry>();
  for (const existing of profile.raceRanks ?? []) {
    byRace.set(existing.race, { ...existing });
  }

  const upsertRace = (entry: Partial<IRaceRankEntry> & { race: Race }) => {
    const prev = byRace.get(entry.race) ?? {
      race: entry.race,
      wins: 0,
      losses: 0,
    };
    byRace.set(entry.race, {
      race: entry.race,
      mmr: entry.mmr ?? prev.mmr,
      peakMmr: Math.max(entry.peakMmr ?? 0, entry.mmr ?? 0, prev.peakMmr ?? 0) || prev.peakMmr,
      league: entry.league ?? prev.league,
      wins: entry.wins !== undefined ? entry.wins : prev.wins,
      losses: entry.losses !== undefined ? entry.losses : prev.losses,
    });
  };

  // 1. Blizzard Ladder Summary API (1v1 entries per race)
  if (accessToken && profile.profileId && /^\d+$/.test(profile.profileId)) {
    const regionHost = profile.region.toLowerCase();
    const regionId = regionCodeToId(profile.region);
    const realmId = profile.realm || 1;
    const summaryUrl = `https://${regionHost}.api.blizzard.com/sc2/profile/${regionId}/${realmId}/${profile.profileId}/ladder/summary`;
    try {
      const resp = await fetch(summaryUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(7000),
      });
      if (resp.ok) {
        const summary = (await resp.json()) as {
          showCaseEntries?: Array<{
            ladderId?: string;
            leagueName?: string;
            wins?: number;
            losses?: number;
            team?: {
              localizedGameMode?: string;
              members?: Array<{ favoriteRace?: string; playerId?: string }>;
            };
          }>;
        };
        const soloEntries = (summary.showCaseEntries ?? []).filter((e) =>
          String(e.team?.localizedGameMode || "").toLowerCase().includes("1v1"),
        );
        for (const entry of soloEntries) {
          const member = entry.team?.members?.[0];
          const race = normalizeRaceName(member?.favoriteRace);
          let mmr: number | undefined;

          // Fetch individual 1v1 ladder to extract exact numeric MMR
          if (entry.ladderId) {
            try {
              const ladderResp = await fetch(
                `https://${regionHost}.api.blizzard.com/sc2/profile/${regionId}/${realmId}/${profile.profileId}/ladder/${entry.ladderId}`,
                {
                  headers: { Authorization: `Bearer ${accessToken}` },
                  signal: AbortSignal.timeout(6000),
                },
              );
              if (ladderResp.ok) {
                const ladderJson = (await ladderResp.json()) as {
                  ladderTeams?: Array<{
                    mmr?: number;
                    teamMembers?: Array<{ id?: string; favoriteRace?: string }>;
                  }>;
                };
                const myTeam = (ladderJson.ladderTeams ?? []).find((t) =>
                  (t.teamMembers ?? []).some((tm) => String(tm.id) === String(profile.profileId)),
                );
                if (myTeam?.mmr && Number.isFinite(myTeam.mmr)) {
                  mmr = Math.round(myTeam.mmr);
                }
              }
            } catch {
              // Non-fatal; SC2 Pulse fills MMR below
            }
          }

          upsertRace({
            race,
            mmr,
            league: formatBlizzardLeague(entry.leagueName),
            wins: Number(entry.wins ?? 0),
            losses: Number(entry.losses ?? 0),
          });
        }
      }
    } catch (err) {
      warnings.push(
        `Lỗi đọc Ladder Summary (${profile.region}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  // 2. SC2 Pulse per-race 1v1 teams (rating + raceGames + league/tier)
  let pulseCharId = profile.sc2PulseCharId;
  let pulsePeakMmr = profile.peakMmr;
  try {
    if (!pulseCharId) {
      const searchRes = await searchSc2PulseCharacters(profile.characterName, profile.region);
      const normName = normalizeSc2Name(profile.characterName);
      const hit =
        searchRes.items.find(
          (c) => c.region === profile.region && normalizeSc2Name(c.name) === normName,
        ) ?? searchRes.items.find((c) => c.region === profile.region);
      if (hit) {
        pulseCharId = hit.characterId;
        pulsePeakMmr = Math.max(pulsePeakMmr ?? 0, hit.peakMmr ?? 0) || pulsePeakMmr;
      }
    }

    if (pulseCharId) {
      const commonResp = await fetch(
        `${env.SC2_PULSE_BASE_URL}/character/${pulseCharId}/common?queue=LOTV_1V1`,
        {
          headers: { Accept: "application/json", "User-Agent": "TZP.GG/0.4 (SC2 Analytics)" },
          signal: AbortSignal.timeout(7000),
        },
      );
      if (commonResp.ok) {
        const commonJson = (await commonResp.json()) as {
          teams?: Array<{
            rating?: number;
            wins?: number;
            losses?: number;
            league?: { type?: number };
            leagueType?: number;
            tierType?: number;
            members?: Array<{
              raceGames?: Record<string, number>;
            }>;
          }>;
        };
        const seenPulseRaces = new Set<Race>();
        // Sort newest season / most recently played first so older seasons never overwrite current MMR
        const sortedTeams = [...(commonJson.teams ?? [])].sort((a, b) => {
          const sA = Number((a as { season?: number }).season ?? 0);
          const sB = Number((b as { season?: number }).season ?? 0);
          return sB - sA;
        });
        for (const team of sortedTeams) {
          const rg = team.members?.[0]?.raceGames ?? {};
          const topRaceKey = Object.entries(rg).sort((a, b) => b[1] - a[1])[0]?.[0];
          const race = normalizeRaceName(topRaceKey);
          const rating = team.rating ? Math.round(team.rating) : undefined;
          const league = pulseLeagueTypeToName(team.league?.type ?? team.leagueType, team.tierType);
          if (seenPulseRaces.has(race)) {
            // Only track historical peak MMR from older seasons
            upsertRace({ race, peakMmr: rating });
            continue;
          }
          seenPulseRaces.add(race);
          upsertRace({
            race,
            mmr: rating,
            peakMmr: rating,
            league,
            wins: Number(team.wins ?? 0),
            losses: Number(team.losses ?? 0),
          });
        }
      }
    }
  } catch {
    // SC2 Pulse enrichment is best-effort alongside Blizzard Ladder API
  }

  const raceRanks = Array.from(byRace.values()).sort(
    (a, b) => (b.mmr ?? 0) - (a.mmr ?? 0) || b.wins + b.losses - (a.wins + a.losses),
  );
  const topRace = raceRanks[0];

  return {
    profile: {
      ...profile,
      sc2PulseCharId: pulseCharId ?? profile.sc2PulseCharId,
      mainRace: topRace?.race ?? profile.mainRace ?? "Random",
      currentMmr: topRace?.mmr ?? profile.currentMmr,
      peakMmr:
        Math.max(pulsePeakMmr ?? 0, ...raceRanks.map((r) => r.peakMmr ?? r.mmr ?? 0)) ||
        profile.peakMmr,
      currentLeague: topRace?.league ?? profile.currentLeague,
      raceRanks,
      lastSyncedAt: new Date(),
    },
    warnings,
  };
}

/**
 * Fetch ~25 recent ladder matches across all linked Battle.net SC2 Profiles via the official
 * Blizzard SC2 Legacy Match History API (`/sc2/legacy/profile/:regionId/:realmId/:profileId/matches`).
 * Never swallows API errors — surfaces explicit diagnostic `warnings[]`.
 */
async function fetchExternalRecentLadderMatches(
  profiles: ISc2Profile[],
  mainRace: Race,
  existingToken?: string | null,
): Promise<{ matches: IExternalLadderMatch[]; warnings: string[] }> {
  const results: IExternalLadderMatch[] = [];
  const warnings: string[] = [];

  const validProfiles = profiles.filter((p) => p.profileId && /^\d+$/.test(p.profileId));
  if (validProfiles.length === 0) {
    warnings.push(
      "Chưa có SC2 Profile ID chính thức từ Battle.net (hãy đăng nhập bằng Battle.net để kéo lịch sử trận Ladder).",
    );
    return { matches: [], warnings };
  }

  let accessToken = existingToken ?? null;
  if (!accessToken) {
    const tokRes = await getBlizzardClientToken();
    accessToken = tokRes.token;
    if (tokRes.warning) warnings.push(tokRes.warning);
  }
  if (!accessToken) {
    return { matches: [], warnings };
  }

  const seenProfileKeys = new Set<string>();
  const seenMatchKeys = new Set<string>();

  for (const profile of validProfiles) {
    const regionUpper = (profile.region || "US").toUpperCase() as "US" | "EU" | "KR" | "CN";
    const regionHost = regionUpper.toLowerCase();
    const regionId = regionCodeToId(regionUpper);
    const realmId = profile.realm || 1;
    const pKey = `${regionId}:${realmId}:${profile.profileId}`;
    if (seenProfileKeys.has(pKey)) continue;
    seenProfileKeys.add(pKey);

    // Official Blizzard SC2 Legacy Matches endpoint: /sc2/legacy/profile/{regionId}/{realmId}/{profileId}/matches
    const url = `https://${regionHost}.api.blizzard.com/sc2/legacy/profile/${regionId}/${realmId}/${profile.profileId}/matches`;
    try {
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        const msg = `Blizzard Match History (${regionUpper} #${profile.profileId}) trả về HTTP ${resp.status}`;
        console.warn(`[TZP.GG Sync] ${msg} (${url})`);
        warnings.push(msg);
        continue;
      }
      const data = (await resp.json()) as {
        matches?: Array<{
          map?: string;
          type?: string;
          decision?: string;
          date?: number;
        }>;
      };
      const profileRace = profile.mainRace && profile.mainRace !== "Random" ? profile.mainRace : mainRace;
      const racePrefix =
        profileRace === "Terran"
          ? "T"
          : profileRace === "Zerg"
            ? "Z"
            : profileRace === "Protoss"
              ? "P"
              : "R";

      for (const m of (data.matches ?? []).slice(0, 25)) {
        if (!m.map || !m.date) continue;
        const externalKey = `bnet:${regionUpper}:${m.date}:${m.map}`;
        if (seenMatchKeys.has(externalKey)) continue;
        seenMatchKeys.add(externalKey);

        const playedAt = new Date(Number(m.date) * 1000);
        const gameType = m.type || "1v1";
        const is1v1 = gameType.toLowerCase().includes("1v1") || gameType.toUpperCase() === "SOLO";
        results.push({
          externalKey,
          mapName: m.map,
          matchup: is1v1 ? `${racePrefix}v? (${regionUpper})` : `${gameType} (${regionUpper})`,
          gameType,
          region: regionUpper,
          result: normalizeDecision(m.decision),
          playedAt,
          source: "blizzard",
        });
      }
    } catch (err) {
      const msg = `Lỗi gọi Blizzard Match History (${regionUpper}): ${
        err instanceof Error ? err.message : String(err)
      }`;
      console.warn(`[TZP.GG Sync] ${msg}`);
      warnings.push(msg);
    }
  }

  results.sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime());
  return { matches: results.slice(0, 35), warnings };
}

/**
 * Full Profile Synchronization (`POST /api/v1/profile/sync`):
 * 1. Auto-discovers all SC2 Profiles across US / EU / KR via Blizzard `/sc2/player/:bnetId`
 * 2. Enriches every server profile with per-race 1v1 MMR/League (`Terran`, `Zerg`, `Protoss`, `Random`)
 * 3. Auto-claims all matching replays in MongoDB & merges any legacy Guest account (incl. Agent tokens)
 * 4. Fetches recent ladder matches across all servers from Blizzard SC2 Legacy Profile API
 * 5. Recomputes ProfileStats and pushes `profile:stats_updated` over Socket.io
 * Never swallows API errors — returns explicit `warnings: string[]`.
 */
export async function syncFullUserProfile(
  userId: string,
  options: { characterName?: string; region?: string } = {},
) {
  const user = await UserModel.findById(userId).lean();
  if (!user) return null;

  const warnings: string[] = [];
  const rawName = options.characterName?.trim() || user.sc2CharacterName;
  const cleanSearchName =
    rawName.replace(/#\d+$/, "").replace(/^(?:\[[^\]]+\]|<[^>]+>)\s*/, "").trim() || rawName;

  // Obtain Blizzard OAuth client token once for multi-region discovery + ladder summary + match history
  const { token: bnetToken, warning: tokenWarning } = await getBlizzardClientToken();
  if (tokenWarning && user.bnetId) {
    warnings.push(tokenWarning);
  }

  // Step 1a: Merge existing profiles with freshly discovered multi-region Battle.net profiles (US / EU / KR)
  const mergedProfiles: ISc2Profile[] = (user.sc2Profiles ?? []).map((p) => ({
    ...p,
    raceRanks: p.raceRanks ? [...p.raceRanks] : [],
  }));

  if (user.bnetId && bnetToken) {
    const { profiles: discovered, warnings: discWarnings } = await discoverAllBlizzardProfiles(
      bnetToken,
      user.bnetId,
      cleanSearchName,
    );
    warnings.push(...discWarnings);
    for (const dp of discovered) {
      const idx = mergedProfiles.findIndex(
        (p) => p.region === dp.region && String(p.profileId) === String(dp.profileId),
      );
      if (idx < 0) {
        mergedProfiles.push(dp);
      } else {
        mergedProfiles[idx] = {
          ...mergedProfiles[idx],
          realm: dp.realm,
          characterName: dp.characterName || mergedProfiles[idx].characterName,
        };
      }
    }
  }

  // Step 1b: Enrich every regional profile with per-race 1v1 MMR & League (Blizzard Ladder + SC2 Pulse)
  let pulseSynced = false;
  let pulseSource = "sc2pulse_live";

  if (mergedProfiles.length > 0) {
    const enrichedList: ISc2Profile[] = [];
    for (const prof of mergedProfiles) {
      const { profile: enriched, warnings: enrWarnings } = await enrichProfileRaceRanks(
        prof,
        bnetToken,
      );
      warnings.push(...enrWarnings);
      if (enriched.currentMmr || (enriched.raceRanks && enriched.raceRanks.length > 0)) {
        pulseSynced = true;
      }
      enrichedList.push(enriched);
    }
    // Sort active regions with highest MMR / US first
    const regionOrder: Record<string, number> = { US: 1, EU: 2, KR: 3, CN: 4 };
    enrichedList.sort(
      (a, b) =>
        (b.currentMmr ?? 0) - (a.currentMmr ?? 0) ||
        (regionOrder[a.region] ?? 9) - (regionOrder[b.region] ?? 9),
    );
    await UserModel.updateOne({ _id: user._id }, { $set: { sc2Profiles: enrichedList } });
  } else {
    // Guest / non-Battle.net fallback: search SC2 Pulse by character name
    const targetRegion = options.region?.trim().toUpperCase() || undefined;
    try {
      const searchRes = await searchSc2PulseCharacters(cleanSearchName, targetRegion);
      pulseSource = searchRes.source;
      const targetNorm = normalizeSc2Name(cleanSearchName);
      const hit =
        searchRes.items.find((c) => normalizeSc2Name(c.name) === targetNorm) ?? searchRes.items[0];
      if (hit) {
        pulseSynced = true;
        const validRegion = (["US", "EU", "KR", "CN"].includes(hit.region) ? hit.region : "US") as
          | "US"
          | "EU"
          | "KR"
          | "CN";
        const baseProf: ISc2Profile = {
          region: validRegion,
          realm: 1,
          profileId: String(hit.characterId),
          characterName: hit.name,
          sc2PulseCharId: hit.characterId,
          mainRace: (hit.mainRace as Race) || "Random",
          currentMmr: hit.currentMmr ?? undefined,
          peakMmr: hit.peakMmr ?? undefined,
          currentLeague: hit.league ?? undefined,
          raceRanks: hit.currentMmr
            ? [
                {
                  race: (hit.mainRace as Race) || "Random",
                  mmr: hit.currentMmr,
                  peakMmr: hit.peakMmr ?? hit.currentMmr,
                  league: hit.league ?? undefined,
                  wins: 0,
                  losses: 0,
                },
              ]
            : [],
          lastSyncedAt: new Date(),
        };
        const { profile: enriched } = await enrichProfileRaceRanks(baseProf, null);
        await UserModel.updateOne({ _id: user._id }, { $set: { sc2Profiles: [enriched] } });
      } else {
        warnings.push(
          `SC2 Pulse không tìm thấy nhân vật "${cleanSearchName}"${targetRegion ? ` tại khu vực ${targetRegion}` : ""}.`,
        );
      }
    } catch (err) {
      pulseSource = "fallback_degraded";
      warnings.push(`SC2 Pulse sync thất bại: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Step 2: Auto-Claim matching replays in DB & merge legacy Guest accounts (incl. Agent tokens)
  const claimSummary = await claimMatchesAndMergeGuest(String(user._id));

  // Step 3: Fetch recent ladder matches across all servers from Blizzard Profile Legacy Matches API
  const refreshedUser = await UserModel.findById(user._id).lean();
  let externalMatchesSynced = 0;
  if (refreshedUser) {
    const mainRace = refreshedUser.sc2Profiles[0]?.mainRace || "Random";
    const { matches: externalMatches, warnings: extWarnings } =
      await fetchExternalRecentLadderMatches(refreshedUser.sc2Profiles, mainRace, bnetToken);
    warnings.push(...extWarnings);

    if (externalMatches.length > 0) {
      await UserModel.updateOne(
        { _id: user._id },
        { $set: { recentExternalMatches: externalMatches } },
      );
      externalMatchesSynced = externalMatches.length;
    } else if (extWarnings.length === 0) {
      warnings.push("Blizzard API không trả về trận đấu gần đây nào cho các SC2 Profile hiện có.");
    }
  }

  // Step 4: Recompute ProfileStats and emit real-time update
  const stats = await computeUserProfileStats(String(user._id), {
    range: 20,
    race: "ALL",
    region: options.region?.trim().toUpperCase() || "ALL",
  });
  if (stats) {
    emitProfileStatsUpdated(String(user._id), stats);
  }

  return {
    synced: pulseSynced || claimSummary.claimedMatches > 0 || externalMatchesSynced > 0,
    pulseSynced,
    source: pulseSource,
    claimSummary,
    externalMatchesSynced,
    warnings,
    stats,
  };
}
