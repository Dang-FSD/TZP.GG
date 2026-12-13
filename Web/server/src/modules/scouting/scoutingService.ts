import type {
  MmrHistoryPointDTO,
  Race,
  ScoutingReportDTO,
  ScoutingSearchItemDTO,
  SmurfSignalDTO,
} from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { env } from "../../config/env.js";
import { Sc2PulseCacheModel } from "../../models/Sc2PulseCache.js";
import { sc2PulseBucket } from "./tokenBucket.js";

/**
 * Two-tier cache for SC2 Pulse public Ladder stats:
 *  L1: In-Memory RAM LRU Cache (TTL 30 min, max 500 entries) -> < 1ms hit!
 *  L2: MongoDB TTL Cache (`Sc2PulseCacheModel`, TTL 30 min) -> survives restarts.
 */
const LRU_MAX_ENTRIES = 500;
const CACHE_TTL_MS = 30 * 60 * 1000;
const ramLruCache = new Map<string, { expiresAt: number; payload: unknown }>();

function readRamLru<T>(key: string): T | null {
  const hit = ramLruCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    ramLruCache.delete(key);
    return null;
  }
  // Refresh LRU recency order
  ramLruCache.delete(key);
  ramLruCache.set(key, hit);
  return hit.payload as T;
}

function writeRamLru(key: string, payload: unknown): void {
  if (ramLruCache.has(key)) ramLruCache.delete(key);
  ramLruCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
  if (ramLruCache.size > LRU_MAX_ENTRIES) {
    const oldestKey = ramLruCache.keys().next().value;
    if (oldestKey) ramLruCache.delete(oldestKey);
  }
}

async function readCache<T>(key: string): Promise<{ data: T; layer: "ram" | "mongo" } | null> {
  // L1 RAM check FIRST (even when MongoDB Atlas is connected -> < 1ms!)
  const ramHit = readRamLru<T>(key);
  if (ramHit !== null) {
    return { data: ramHit, layer: "ram" };
  }
  if (isDbConnected()) {
    const doc = await Sc2PulseCacheModel.findOne({ cacheKey: key }).lean();
    if (doc) {
      writeRamLru(key, doc.payload);
      return { data: doc.payload as T, layer: "mongo" };
    }
  }
  return null;
}

async function writeCache(key: string, payload: unknown): Promise<void> {
  writeRamLru(key, payload);
  if (isDbConnected()) {
    await Sc2PulseCacheModel.findOneAndUpdate(
      { cacheKey: key },
      { $set: { payload, createdAt: new Date() } },
      { upsert: true },
    ).catch((err) => {
      console.warn("[TZP.GG Scouting] Failed to cache SC2 Pulse data:", err instanceof Error ? err.message : err);
    });
  }
}

/** In-flight request coalescing (SRV-R09): concurrent identical cache misses share one request. */
const inFlightRequests = new Map<string, Promise<unknown>>();

function coalesceRequest<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) return existing as Promise<T>;
  const p = factory().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, p as unknown as Promise<T>);
  return p;
}

function normalizeRace(raw: unknown): Race {
  const s = String(raw || "").toUpperCase();
  if (s.includes("TERRAN")) return "Terran";
  if (s.includes("ZERG")) return "Zerg";
  if (s.includes("PROTOSS")) return "Protoss";
  return "Random";
}

/**
 * Clean an SC2 display name: strip leading clan/tag tokens (`[CLAN]`, `<CLAN>`,
 * `&lt;CLAN&gt;`, `<sp/>` separators) and the `#1234` BattleTag discriminator.
 */
export function cleanSc2DisplayName(raw: string | null | undefined): string {
  if (!raw) return "";
  let s = String(raw).trim();
  s = s.replace(
    /^(?:\s*(?:\[[^\]]+\]|<[^>]+>|&lt;[^&]+&gt;)(?:\s*<sp\s*\/>)?\s*)+/g,
    "",
  );
  s = s.replace(/#[\w-]+\s*$/, "").trim();
  return s;
}

function inferLeagueFromMmr(mmr: number | null): string {
  if (!mmr) return "Unranked";
  if (mmr < 2100) return "Bronze";
  if (mmr < 2450) return "Silver";
  if (mmr < 2800) return "Gold";
  if (mmr < 3200) return "Platinum";
  if (mmr < 4200) return "Diamond";
  if (mmr < 5200) return "Master";
  return "Grandmaster";
}

/**
 * Transparent heuristic Smurf Assessment based on observable ladder anomalies:
 * - Peak MMR vs Current MMR tanking gap (>= 450 MMR drop)
 * - Abnormal winrate (> 68% over >= 15 games)
 * - Barcode account (`|||||||||`) combined with high winrate or MMR variance
 * - Steep MMR volatility (> 350 MMR swing in recent history)
 */
export function assessSmurfSignals(params: {
  name: string;
  currentMmr: number | null;
  peakMmr: number | null;
  winratePct: number;
  totalGames: number;
  mmrHistory: MmrHistoryPointDTO[];
}): ScoutingReportDTO["smurfAssessment"] {
  const signals: SmurfSignalDTO[] = [];
  let score = 0;

  const isBarcode = /^[Il|1]{6,}$/.test(params.name.trim());
  if (isBarcode) {
    score += 18;
    signals.push({
      code: "BARCODE_ID",
      label: "Barcode Account",
      detail: "Uses an obfuscated barcode tag commonly seen on alt/smurf accounts.",
      weight: 18,
    });
  }

  if (params.currentMmr && params.peakMmr && params.peakMmr - params.currentMmr >= 450) {
    const gap = params.peakMmr - params.currentMmr;
    const weight = gap >= 700 ? 38 : 26;
    score += weight;
    signals.push({
      code: "PEAK_MMR_DROP",
      label: `Peak MMR Gap (-${gap} MMR)`,
      detail: `Current MMR (${params.currentMmr}) sits ${gap} points below recent peak (${params.peakMmr}).`,
      weight,
    });
  }

  if (params.totalGames >= 15 && params.winratePct >= 68) {
    const weight = params.winratePct >= 78 ? 34 : 22;
    score += weight;
    signals.push({
      code: "HIGH_WINRATE",
      label: `High Winrate (${params.winratePct}%)`,
      detail: `Sustaining ${params.winratePct}% winrate across ${params.totalGames} games indicates rapid MMR climbing.`,
      weight,
    });
  }

  if (params.mmrHistory.length >= 4) {
    const vals = params.mmrHistory.map((p) => p.mmr);
    const swing = Math.max(...vals) - Math.min(...vals);
    if (swing >= 380) {
      score += 20;
      signals.push({
        code: "MMR_VOLATILITY",
        label: `High MMR Swing (${swing} MMR)`,
        detail: `Large ${swing}-point MMR fluctuation over the recent ladder window.`,
        weight: 20,
      });
    }
  }

  if (params.totalGames > 0 && params.totalGames <= 35 && params.winratePct >= 65) {
    score += 16;
    signals.push({
      code: "FRESH_ACCOUNT_SURGE",
      label: "Low-Game Surge",
      detail: `Only ${params.totalGames} recorded games with ${params.winratePct}% winrate.`,
      weight: 16,
    });
  }

  const clamped = Math.min(100, score);
  const level = clamped >= 60 ? "HIGH" : clamped >= 30 ? "MEDIUM" : "LOW";
  const summary =
    level === "HIGH"
      ? "Multiple strong smurf or MMR-tanking indicators detected — expect sharper mechanics than current MMR."
      : level === "MEDIUM"
        ? "Some notable ladder variance detected; opponent may be climbing on an off-race or alt account."
        : "Consistent ladder profile matching current MMR range — no strong smurf indicators.";

  return { level, score: clamped, summary, signals };
}

export async function searchSc2PulseCharacters(
  query: string,
  region?: string,
  timeoutMs = 2400,
): Promise<{ items: ScoutingSearchItemDTO[]; source: "sc2pulse_live" | "sc2pulse_cache" | "fallback_degraded" }> {
  const cleanQ = cleanSc2DisplayName(query);
  const cacheKey = `search:${cleanQ.toLowerCase()}:${(region || "ALL").toUpperCase()}`;

  const cached = await readCache<ScoutingSearchItemDTO[]>(cacheKey);
  if (cached) {
    return { items: cached.data, source: "sc2pulse_cache" };
  }

  // Gộp request trùng khi cache miss (SRV-R09)
  if (inFlightRequests.has(cacheKey)) {
    return (await inFlightRequests.get(cacheKey)) as {
      items: ScoutingSearchItemDTO[];
      source: "sc2pulse_live" | "sc2pulse_cache" | "fallback_degraded";
    };
  }

  return coalesceRequest(cacheKey, async () => {
    try {
      if (!sc2PulseBucket.tryConsume(1)) {
        return { items: [], source: "fallback_degraded" };
      }

      const url = new URL(`${env.SC2_PULSE_BASE_URL}/character/search`);
      url.searchParams.set("term", cleanQ);
      const resp = await fetch(url.toString(), {
        headers: { Accept: "application/json", "User-Agent": "TZP.GG/0.2 (SC2 Analytics)" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) throw new Error(`SC2 Pulse search HTTP ${resp.status}`);

      const raw = (await resp.json()) as Array<{
        members?: {
          character?: { id?: number; name?: string; realm?: number; region?: string };
          clan?: { tag?: string };
          raceGames?: Record<string, number>;
        };
        currentStats?: { rating?: number; gamesPlayed?: number };
        ratingMax?: number;
        leagueMax?: { type?: string };
      }>;

      const items: ScoutingSearchItemDTO[] = (Array.isArray(raw) ? raw : [])
        .slice(0, 15)
        .map((entry) => {
          const ch = entry.members?.character;
          const raceGames = entry.members?.raceGames ?? {};
          const topRace = Object.entries(raceGames).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "RANDOM";
          const currentMmr = entry.currentStats?.rating ?? null;
          const peakMmr = entry.ratingMax ?? currentMmr;
          return {
            characterId: Number(ch?.id ?? 0),
            name: cleanSc2DisplayName(ch?.name ?? cleanQ),
            clanTag: entry.members?.clan?.tag ?? null,
            region: String(ch?.region ?? "US").toUpperCase(),
            mainRace: normalizeRace(topRace),
            currentMmr,
            peakMmr,
            league: entry.leagueMax?.type ?? inferLeagueFromMmr(currentMmr),
            gamesPlayed: Number(entry.currentStats?.gamesPlayed ?? 0),
          };
        })
        .filter((item) => item.characterId > 0)
        .filter((item) => !region || region === "ALL" || item.region === region.toUpperCase());

      await writeCache(cacheKey, items);
      return { items, source: "sc2pulse_live" };
    } catch (err) {
      console.warn("[TZP.GG Scouting] SC2 Pulse search degraded:", err instanceof Error ? err.message : err);
      return { items: [], source: "fallback_degraded" };
    }
  });
}

/** A single SC2 Pulse `/character/{id}/common?queue=LOTV_1V1` team (per race). */
export interface Sc2PulseCommonTeam {
  rating?: number;
  wins?: number;
  losses?: number;
  league?: { type?: number };
  leagueType?: number;
  tierType?: number;
  season?: number;
  members?: Array<{
    raceGames?: Record<string, number>;
  }>;
}

/**
 * Fetch the raw SC2 Pulse `/character/{id}/common?queue=LOTV_1V1` teams
 * (SRV-R09: shared token bucket + cache + request coalescing).
 * Teams are sorted newest season first so callers never let an older
 * season overwrite the current MMR.
 */
export async function getSc2PulseCharacterCommon(
  characterId: number,
  timeoutMs = 2600,
): Promise<{ teams: Sc2PulseCommonTeam[] }> {
  const cacheKey = `common_v1:${characterId}`;

  const cached = await readCache<{ teams: Sc2PulseCommonTeam[] }>(cacheKey);
  if (cached) return { teams: cached.data.teams };

  // Gộp request trùng khi cache miss (SRV-R09)
  if (inFlightRequests.has(cacheKey)) {
    return (await inFlightRequests.get(cacheKey)) as { teams: Sc2PulseCommonTeam[] };
  }

  return coalesceRequest(cacheKey, async () => {
    try {
      if (!sc2PulseBucket.tryConsume(1)) {
        return { teams: [] };
      }
      const url = `${env.SC2_PULSE_BASE_URL}/character/${characterId}/common?queue=LOTV_1V1`;
      const resp = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "TZP.GG/0.2 (SC2 Analytics)" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) throw new Error(`SC2 Pulse common HTTP ${resp.status}`);
      const data = (await resp.json()) as { teams?: Sc2PulseCommonTeam[] };
      // Newest season / most recently played first
      const teams = (data.teams ?? []).slice().sort((a, b) => {
        const sA = Number(a.season ?? 0);
        const sB = Number(b.season ?? 0);
        return sB - sA;
      });
      const result = { teams };
      await writeCache(cacheKey, result);
      return result;
    } catch (err) {
      console.warn(
        "[TZP.GG Scouting] SC2 Pulse common degraded:",
        err instanceof Error ? err.message : err,
      );
      return { teams: [] };
    }
  });
}

const PULSE_LEAGUE_NAMES: Record<number, string> = {
  0: "Bronze",
  1: "Silver",
  2: "Gold",
  3: "Platinum",
  4: "Diamond",
  5: "Master",
  6: "Grandmaster",
};

/**
 * Fair-Play Security Guard: Strips any unexpected fields and guarantees
 * ONLY public SC2 Ladder statistics are ever sent to the Loading Screen.
 * Never includes private replays, build orders, or opponent archetypes.
 */
export function sanitizeFairPlayScoutingReport(
  report: ScoutingReportDTO | null,
): ScoutingReportDTO | null {
  if (!report) return null;
  return {
    characterId: report.characterId,
    name: report.name,
    clanTag: report.clanTag ?? null,
    region: report.region,
    mainRace: report.mainRace,
    currentMmr: report.currentMmr,
    peakMmr: report.peakMmr,
    league: report.league,
    winratePct: report.winratePct,
    recent20WinratePct: report.recent20WinratePct ?? report.winratePct,
    recent20Games: report.recent20Games ?? Math.min(report.totalGames, 20),
    recentForm: (report.recentForm ?? []).slice(0, 5),
    totalGames: report.totalGames,
    mmrHistory: report.mmrHistory.slice(-20),
    smurfAssessment: {
      level: report.smurfAssessment.level,
      score: report.smurfAssessment.score,
      summary: report.smurfAssessment.summary,
      signals: report.smurfAssessment.signals.map((s) => ({
        code: s.code,
        label: s.label,
        detail: s.detail,
        weight: s.weight,
      })),
    },
    cachedAt: report.cachedAt,
    source: report.source,
  };
}

export async function getSc2PulseCharacterReport(
  characterId: number,
  fallbackName = "Unknown",
  timeoutMs = 2600,
): Promise<ScoutingReportDTO> {
  const cacheKey = `report_v2:${characterId}`;
  const cached = await readCache<ScoutingReportDTO>(cacheKey);
  if (cached) {
    return { ...cached.data, source: "sc2pulse_cache" };
  }

  // Gộp request trùng khi cache miss (SRV-R09)
  if (inFlightRequests.has(cacheKey)) {
    return (await inFlightRequests.get(cacheKey)) as ScoutingReportDTO;
  }

  return coalesceRequest(cacheKey, async () => {
    if (!sc2PulseBucket.tryConsume(1)) {
      return buildDegradedReport(characterId, fallbackName);
    }

    try {
    const url = `${env.SC2_PULSE_BASE_URL}/character/${characterId}/common?queue=LOTV_1V1`;
    const resp = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "TZP.GG/0.2 (SC2 Analytics)" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) throw new Error(`SC2 Pulse report HTTP ${resp.status}`);

    const data = (await resp.json()) as {
      linkedDistinctCharacters?: Array<{
        members?: {
          character?: { name?: string; region?: string };
          clan?: { tag?: string };
          raceGames?: Record<string, number>;
        };
        currentStats?: { rating?: number; gamesPlayed?: number; wins?: number; losses?: number };
        ratingMax?: number;
      }>;
      teams?: Array<{
        rating?: number;
        wins?: number;
        losses?: number;
        region?: string;
        season?: number;
        league?: { type?: number };
        leagueType?: number;
        tierType?: number;
      }>;
      matches?: Array<{
        participants?: Array<{
          participant?: {
            playerCharacterId?: number;
            decision?: string;
          };
        }>;
      }>;
      history?: {
        dateTime?: string[];
        rating?: number[];
        games?: number[];
        wins?: number[];
      };
      mmrHistory?: Array<{ timestamp?: string; rating?: number; games?: number }>;
    };

    // SRV-R09: pick the newest season, not blindly teams[0]
    const sortedTeams = [...(data.teams ?? [])].sort((a, b) => {
      const sA = Number((a as { season?: number }).season ?? 0);
      const sB = Number((b as { season?: number }).season ?? 0);
      return sB - sA;
    });
    const primary = data.linkedDistinctCharacters?.[0];
    const primaryTeam = sortedTeams[0];
    const name = cleanSc2DisplayName(primary?.members?.character?.name ?? fallbackName);
    const region = String(
      primary?.members?.character?.region ?? primaryTeam?.region ?? "US",
    ).toUpperCase();
    const raceGames = primary?.members?.raceGames ?? {};
    const topRace = Object.entries(raceGames).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "RANDOM";

    const currentMmr =
      typeof primaryTeam?.rating === "number"
        ? Math.round(primaryTeam.rating)
        : typeof primary?.currentStats?.rating === "number"
          ? Math.round(primary.currentStats.rating)
          : null;
    const peakMmr =
      typeof primary?.ratingMax === "number" ? Math.round(primary.ratingMax) : currentMmr;

    const wins = Number(primaryTeam?.wins ?? primary?.currentStats?.wins ?? 0);
    const losses = Number(primaryTeam?.losses ?? primary?.currentStats?.losses ?? 0);
    const totalGames = Number(
      wins + losses > 0 ? wins + losses : (primary?.currentStats?.gamesPlayed ?? 0),
    );
    const winratePct =
      wins + losses > 0 ? Math.round((wins / (wins + losses)) * 1000) / 10 : 50.0;

    // Extract public MMR history from SC2 Pulse `history` parallel arrays (or fallback `mmrHistory`)
    let mmrHistory: MmrHistoryPointDTO[] = [];
    if (Array.isArray(data.history?.dateTime) && Array.isArray(data.history?.rating)) {
      const len = Math.min(data.history.dateTime.length, data.history.rating.length);
      const start = Math.max(0, len - 30);
      for (let i = start; i < len; i++) {
        const dt = data.history.dateTime[i];
        const rt = data.history.rating[i];
        if (dt && typeof rt === "number") {
          mmrHistory.push({
            date: String(dt).slice(0, 10),
            mmr: Math.round(rt),
            gamesPlayed: data.history.games?.[i],
          });
        }
      }
    } else if (Array.isArray(data.mmrHistory)) {
      mmrHistory = data.mmrHistory
        .filter((pt) => typeof pt.rating === "number" && pt.timestamp)
        .slice(-30)
        .map((pt) => ({
          date: String(pt.timestamp).slice(0, 10),
          mmr: Math.round(pt.rating!),
          gamesPlayed: pt.games,
        }));
    }

    // Extract last 5 public ladder W/L results & last 20-game public winrate
    const matchDecisions: Array<"W" | "L"> = [];
    for (const m of data.matches ?? []) {
      const p = m.participants?.find(
        (entry) => Number(entry.participant?.playerCharacterId) === characterId,
      );
      const dec = String(p?.participant?.decision ?? "").toUpperCase();
      if (dec === "WIN") matchDecisions.push("W");
      else if (dec === "LOSS") matchDecisions.push("L");
    }

    const recentForm = matchDecisions.slice(0, 5);
    let recent20WinratePct: number | null = null;
    let recent20Games = 0;

    // Try deriving a ~20-game window from public `history.wins` & `history.games` deltas if matches < 20
    if (
      matchDecisions.length < 20 &&
      Array.isArray(data.history?.games) &&
      Array.isArray(data.history?.wins) &&
      data.history.games.length >= 2
    ) {
      const gArr = data.history.games;
      const wArr = data.history.wins;
      const lastIdx = Math.min(gArr.length, wArr.length) - 1;
      const latestGames = gArr[lastIdx] ?? 0;
      const latestWins = wArr[lastIdx] ?? 0;
      for (let i = lastIdx - 1; i >= 0; i--) {
        const dg = latestGames - (gArr[i] ?? 0);
        const dw = latestWins - (wArr[i] ?? 0);
        if (dg >= 15 && dg <= 35 && dw >= 0 && dw <= dg) {
          recent20Games = dg;
          recent20WinratePct = Math.round((dw / dg) * 1000) / 10;
          break;
        }
      }
    }

    if (recent20WinratePct === null) {
      if (matchDecisions.length > 0) {
        const sample = matchDecisions.slice(0, 20);
        const wCount = sample.filter((r) => r === "W").length;
        recent20Games = sample.length;
        recent20WinratePct = Math.round((wCount / sample.length) * 1000) / 10;
      } else {
        recent20Games = Math.min(totalGames, 20);
        recent20WinratePct = winratePct;
      }
    }

    const leagueNum = primaryTeam?.league?.type ?? primaryTeam?.leagueType;
    const baseLeague =
      typeof leagueNum === "number" && PULSE_LEAGUE_NAMES[leagueNum]
        ? PULSE_LEAGUE_NAMES[leagueNum]
        : inferLeagueFromMmr(currentMmr);
    const tier = primaryTeam?.tierType;
    const league =
      typeof tier === "number" && tier >= 1 && tier <= 3 ? `${baseLeague} ${tier}` : baseLeague;

    const smurfAssessment = assessSmurfSignals({
      name,
      currentMmr,
      peakMmr,
      winratePct: recent20WinratePct ?? winratePct,
      totalGames,
      mmrHistory,
    });

    const report: ScoutingReportDTO = {
      characterId,
      name,
      clanTag: primary?.members?.clan?.tag ?? null,
      region,
      mainRace: normalizeRace(topRace),
      currentMmr,
      peakMmr,
      league,
      winratePct,
      recent20WinratePct,
      recent20Games,
      recentForm,
      totalGames,
      mmrHistory,
      smurfAssessment,
      cachedAt: new Date().toISOString(),
      source: "sc2pulse_live",
    };

      await writeCache(cacheKey, report);
      return report;
    } catch (err) {
      console.warn("[TZP.GG Scouting] SC2 Pulse report degraded:", err instanceof Error ? err.message : err);
      return buildDegradedReport(characterId, fallbackName);
    }
  });
}

function buildDegradedReport(characterId: number, name: string): ScoutingReportDTO {
  return {
    characterId,
    name,
    clanTag: null,
    region: "US",
    mainRace: "Random",
    currentMmr: null,
    peakMmr: null,
    league: "Unranked",
    winratePct: 50,
    recent20WinratePct: null,
    recent20Games: 0,
    recentForm: [],
    totalGames: 0,
    mmrHistory: [],
    smurfAssessment: {
      level: "LOW",
      score: 0,
      summary: "SC2 Pulse API is temporarily rate-limited or unreachable; showing graceful fallback.",
      signals: [],
    },
    cachedAt: new Date().toISOString(),
    source: "fallback_degraded",
  };
}
