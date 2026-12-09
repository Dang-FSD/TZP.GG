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

/** In-memory fallback cache when MongoDB is disconnected in demo mode. */
const memCache = new Map<string, { expiresAt: number; payload: unknown }>();
const CACHE_TTL_MS = 30 * 60 * 1000;

async function readCache<T>(key: string): Promise<T | null> {
  if (isDbConnected()) {
    const doc = await Sc2PulseCacheModel.findOne({ cacheKey: key }).lean();
    if (doc) return doc.payload as T;
    return null;
  }
  const hit = memCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.payload as T;
  return null;
}

async function writeCache(key: string, payload: unknown): Promise<void> {
  if (isDbConnected()) {
    await Sc2PulseCacheModel.findOneAndUpdate(
      { cacheKey: key },
      { $set: { payload, createdAt: new Date() } },
      { upsert: true },
    );
    return;
  }
  memCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
}

function normalizeRace(raw: unknown): Race {
  const s = String(raw || "").toUpperCase();
  if (s.includes("TERRAN")) return "Terran";
  if (s.includes("ZERG")) return "Zerg";
  if (s.includes("PROTOSS")) return "Protoss";
  return "Random";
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
): Promise<{ items: ScoutingSearchItemDTO[]; source: "sc2pulse_live" | "sc2pulse_cache" | "fallback_degraded" }> {
  const cleanQ = query.trim();
  const cacheKey = `search:${cleanQ.toLowerCase()}:${(region || "ALL").toUpperCase()}`;

  const cached = await readCache<ScoutingSearchItemDTO[]>(cacheKey);
  if (cached) {
    return { items: cached, source: "sc2pulse_cache" };
  }

  if (!sc2PulseBucket.tryConsume(1)) {
    return { items: [], source: "fallback_degraded" };
  }

  try {
    const url = new URL(`${env.SC2_PULSE_BASE_URL}/character/search`);
    url.searchParams.set("term", cleanQ);
    const resp = await fetch(url.toString(), {
      headers: { Accept: "application/json", "User-Agent": "TZP.GG/0.2 (SC2 Analytics)" },
      signal: AbortSignal.timeout(6000),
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
          name: String(ch?.name ?? cleanQ).split("#")[0],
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
}

export async function getSc2PulseCharacterReport(
  characterId: number,
  fallbackName = "Unknown",
): Promise<ScoutingReportDTO> {
  const cacheKey = `report:${characterId}`;
  const cached = await readCache<ScoutingReportDTO>(cacheKey);
  if (cached) {
    return { ...cached, source: "sc2pulse_cache" };
  }

  if (!sc2PulseBucket.tryConsume(1)) {
    return buildDegradedReport(characterId, fallbackName);
  }

  try {
    const url = `${env.SC2_PULSE_BASE_URL}/character/${characterId}/common?queue=LOTV_1V1`;
    const resp = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "TZP.GG/0.2 (SC2 Analytics)" },
      signal: AbortSignal.timeout(7000),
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
      mmrHistory?: Array<{ timestamp?: string; rating?: number; games?: number }>;
    };

    const primary = data.linkedDistinctCharacters?.[0];
    const name = String(primary?.members?.character?.name ?? fallbackName).split("#")[0];
    const region = String(primary?.members?.character?.region ?? "US").toUpperCase();
    const raceGames = primary?.members?.raceGames ?? {};
    const topRace = Object.entries(raceGames).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "RANDOM";
    const currentMmr = primary?.currentStats?.rating ?? null;
    const peakMmr = primary?.ratingMax ?? currentMmr;
    const wins = Number(primary?.currentStats?.wins ?? 0);
    const losses = Number(primary?.currentStats?.losses ?? 0);
    const totalGames = Number(primary?.currentStats?.gamesPlayed ?? wins + losses);
    const winratePct =
      wins + losses > 0 ? Math.round((wins / (wins + losses)) * 1000) / 10 : 50.0;

    const mmrHistory: MmrHistoryPointDTO[] = (data.mmrHistory ?? [])
      .filter((pt) => typeof pt.rating === "number" && pt.timestamp)
      .slice(-30)
      .map((pt) => ({
        date: String(pt.timestamp).slice(0, 10),
        mmr: Math.round(pt.rating!),
        gamesPlayed: pt.games,
      }));

    const smurfAssessment = assessSmurfSignals({
      name,
      currentMmr,
      peakMmr,
      winratePct,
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
      league: inferLeagueFromMmr(currentMmr),
      winratePct,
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
