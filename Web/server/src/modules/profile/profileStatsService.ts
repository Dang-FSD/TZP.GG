import mongoose from "mongoose";
import type {
  AgentDeviceState,
  AvgRankSummaryDTO,
  ProfileStatsDTO,
  Race,
  RaceRankEntryDTO,
  RaceSpecificMetricDTO,
  RecentLadderMatchDTO,
} from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { MatchModel, type IMatch } from "../../models/Match.js";
import { ReplayAnalysisModel, type IReplayAnalysis } from "../../models/ReplayAnalysis.js";
import { UserModel } from "../../models/User.js";
import { UserMatchModel } from "../../models/UserMatch.js";
import { serializeAgentDevice } from "../auth/authRoutes.js";

const SCORE_BANDS: Array<{ lo: number; hi: number; tier: string }> = [
  { lo: 0, hi: 29, tier: "Bronze" },
  { lo: 30, hi: 44, tier: "Silver" },
  { lo: 45, hi: 59, tier: "Gold" },
  { lo: 60, hi: 74, tier: "Platinum" },
  { lo: 75, hi: 87, tier: "Diamond" },
  { lo: 88, hi: 95, tier: "Master" },
  { lo: 96, hi: 100, tier: "Grandmaster" },
];

export function scoreToRankSummary(rawScore: number): AvgRankSummaryDTO {
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  if (score >= 96) {
    return { tier: "Grandmaster", division: null, displayLabel: "Grandmaster", score };
  }
  for (const band of SCORE_BANDS) {
    if (score >= band.lo && score <= band.hi) {
      const frac = (score - band.lo) / Math.max(1, band.hi - band.lo);
      const division = frac >= 2 / 3 ? 1 : frac >= 1 / 3 ? 2 : 3;
      return {
        tier: band.tier,
        division,
        displayLabel: `${band.tier} ${division}`,
        score,
      };
    }
  }
  return { tier: "Bronze", division: 3, displayLabel: "Bronze 3", score };
}

function pickLiveAgentState(states: AgentDeviceState[]): AgentDeviceState {
  if (states.includes("IN_GAME")) return "IN_GAME";
  if (states.includes("LOADING")) return "LOADING";
  if (states.includes("IDLE")) return "IDLE";
  if (states.includes("ONLINE")) return "ONLINE";
  return "OFFLINE";
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export async function computeUserProfileStats(
  userId: string,
  options: { range?: number; race?: string; region?: string } = {},
): Promise<ProfileStatsDTO | null> {
  if (!isDbConnected() || !mongoose.isValidObjectId(userId)) {
    return null;
  }

  const user = await UserModel.findById(userId).lean();
  if (!user) return null;

  const range = Math.max(5, Math.min(50, options.range ?? 20));
  const raceFilter = (options.race || "ALL").trim();
  const regionFilter = (options.region || "ALL").trim().toUpperCase();

  const availableRegions = Array.from(
    new Set((user.sc2Profiles ?? []).map((p) => p.region.toUpperCase())),
  );
  if (availableRegions.length === 0) availableRegions.push("US");

  const selectedProfile =
    regionFilter !== "ALL"
      ? user.sc2Profiles?.find((p) => p.region.toUpperCase() === regionFilter) ??
        user.sc2Profiles?.[0]
      : user.sc2Profiles?.[0];
  const displayRegion =
    regionFilter !== "ALL" ? regionFilter : selectedProfile?.region ?? "US";

  // Pull up to 60 recent user_matches so race filter & delta vs previous 5 games have room
  const userMatches = await UserMatchModel.find({ userId: user._id })
    .sort({ createdAt: -1 })
    .limit(60)
    .lean();

  const matchIds = userMatches.map((um) => um.matchId);
  const [matches, analyses] = await Promise.all([
    MatchModel.find({ _id: { $in: matchIds }, parseStatus: "PARSED" }).lean(),
    // Include any analysis that already has deterministicSummary (even if Gemini text is still running or timed out)
    ReplayAnalysisModel.find({
      matchId: { $in: matchIds },
      $or: [{ status: "COMPLETED" }, { deterministicSummary: { $exists: true, $ne: null } }],
    }).lean(),
  ]);

  const matchMap = new Map<string, IMatch>(matches.map((m) => [String(m._id), m as unknown as IMatch]));
  const analysisMap = new Map<string, IReplayAnalysis>();
  const analysisQuality = (a: IReplayAnalysis | undefined): number => {
    if (!a) return 0;
    let q = 0;
    if (a.deterministicSummary?.estimated_performance_rank?.macro_rank) q += 4;
    if (a.status === "COMPLETED") q += 2;
    if (a.aiReport?.primary_drill?.metric_key) q += 1;
    return q;
  };
  for (const raw of analyses) {
    const a = raw as unknown as IReplayAnalysis;
    const keyPreferred = `${String(a.matchId)}:${a.perspectivePlayerSlot}:${a.locale}`;
    const keyAny = `${String(a.matchId)}:${a.perspectivePlayerSlot}`;
    const prevPref = analysisMap.get(keyPreferred);
    if (!prevPref || analysisQuality(a) >= analysisQuality(prevPref)) {
      analysisMap.set(keyPreferred, a);
    }
    const prevAny = analysisMap.get(keyAny);
    if (!prevAny || analysisQuality(a) > analysisQuality(prevAny)) {
      analysisMap.set(keyAny, a);
    }
  }

  interface MatchRow {
    userMatchId: string;
    replayHash: string;
    region: string;
    playedAt: Date;
    mapName: string;
    matchup: string;
    race: Race;
    result: "Win" | "Loss" | "Tie" | "Unknown";
    durationSec: number;
    sq: number;
    apm: number;
    supplyBlockPct: number;
    workersAt5m: number | null;
    workersAt7m: number | null;
    unspentEarly: number | null;
    overallGrade: string | null;
    overallScore: number;
    macroScore: number;
    microScore: number;
    archetype: string | null;
    archetypeCategory: string | null;
  }

  const allRows: MatchRow[] = [];
  for (const um of userMatches) {
    const m = matchMap.get(String(um.matchId));
    if (!m) continue;
    const matchRegion = (m.metadata.region || "US").toUpperCase();
    if (regionFilter !== "ALL" && matchRegion !== regionFilter) {
      continue;
    }
    const targetPlayer =
      m.players.find((p) => p.slotId === um.perspectivePlayerSlot) ?? m.players[0];
    if (!targetPlayer) continue;
    if (raceFilter !== "ALL" && targetPlayer.race.toLowerCase() !== raceFilter.toLowerCase()) {
      continue;
    }

    const analysis =
      analysisMap.get(`${String(m._id)}:${um.perspectivePlayerSlot}:${um.preferredLocale}`) ??
      analysisMap.get(`${String(m._id)}:${um.perspectivePlayerSlot}`);
    const summary = analysis?.deterministicSummary;
    const est = summary?.estimated_performance_rank;

    const macroScore =
      est?.macro_score ??
      (est?.macro_rank ? Math.round(est.macro_rank.score_index) : undefined) ??
      analysis?.aiReport?.pillar_scores.macro_economy ??
      55;
    const microScore =
      est?.micro_score ??
      (est?.micro_rank ? Math.round(est.micro_rank.score_index) : undefined) ??
      analysis?.aiReport?.pillar_scores.engagements ??
      55;
    const overallScore =
      est?.overall_score ??
      Math.round((macroScore + microScore) / 2);

    const sbSec =
      summary?.layer2_benchmark_comparison.metrics.total_supply_block_sec?.actual ??
      m.telemetrySeries.supplyBlockIntervals
        .filter((iv) => iv.slotId === um.perspectivePlayerSlot)
        .reduce((acc, iv) => acc + Math.max(0, iv.endSec - iv.startSec), 0);
    const sbPct = round1((sbSec / Math.max(60, m.metadata.durationSec)) * 100);

    const w5 = summary?.layer2_benchmark_comparison.metrics.workers_at_5m?.actual ?? null;
    const w7 = summary?.layer2_benchmark_comparison.metrics.workers_at_7m?.actual ?? null;
    const unspentEarly =
      summary?.layer2_benchmark_comparison.metrics.avg_unspent_minerals_early?.actual ?? null;

    allRows.push({
      userMatchId: String(um._id),
      replayHash: m.replayHash,
      region: matchRegion,
      playedAt: m.metadata.playedAt ? new Date(m.metadata.playedAt) : new Date(um.createdAt),
      mapName: m.metadata.mapName,
      matchup: m.metadata.matchup,
      race: targetPlayer.race,
      result: targetPlayer.result,
      durationSec: m.metadata.durationSec,
      sq: targetPlayer.spendingQuotient,
      apm: targetPlayer.apm,
      supplyBlockPct: sbPct,
      workersAt5m: w5,
      workersAt7m: w7,
      unspentEarly,
      overallGrade: analysis?.aiReport?.overall_grade ?? null,
      overallScore,
      macroScore,
      microScore,
      archetype: summary?.layer1_archetype.player_archetype ?? null,
      archetypeCategory: summary?.layer1_archetype.archetype_category ?? null,
    });
  }

  // Sort strictly newest -> oldest by actual match playedAt so trendSeries & deltas are true chronological order
  allRows.sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime());

  const rows = allRows.slice(0, range);
  const wins = rows.filter((r) => r.result === "Win").length;
  const losses = rows.filter((r) => r.result === "Loss").length;
  const decided = wins + losses;
  const winratePct = decided > 0 ? round1((wins / decided) * 100) : 0;

  // Recent form (last 10 games, newest first -> reverse for visual left-to-right chronology)
  const recentForm = rows
    .slice(0, 10)
    .map((r) => (r.result === "Win" ? "W" : r.result === "Loss" ? "L" : "T") as "W" | "L" | "T");

  // Streak from most recent game
  let streakType: "W" | "L" | "N" = "N";
  let streakCount = 0;
  for (const r of rows) {
    if (r.result !== "Win" && r.result !== "Loss") break;
    const code = r.result === "Win" ? "W" : "L";
    if (streakType === "N") {
      streakType = code;
      streakCount = 1;
    } else if (streakType === code) {
      streakCount += 1;
    } else {
      break;
    }
  }

  // Average Macro / Micro / Overall Ranks across selected window
  const avgMacroScore = rows.length > 0 ? Math.round(avg(rows.map((r) => r.macroScore))) : 50;
  const avgMicroScore = rows.length > 0 ? Math.round(avg(rows.map((r) => r.microScore))) : 50;
  const avgOverallScore =
    rows.length > 0 ? Math.round((avgMacroScore + avgMicroScore) / 2) : 50;

  // Core metrics + Delta (most recent 5 games vs prior 5 games)
  const recent5 = rows.slice(0, 5);
  const prev5 = rows.slice(5, 10);

  const avgSq = round1(avg(rows.map((r) => r.sq)));
  const avgApm = round1(avg(rows.map((r) => r.apm)));
  const avgSupplyBlockPct = round1(avg(rows.map((r) => r.supplyBlockPct)));
  const w5Vals = rows.map((r) => r.workersAt5m).filter((v): v is number => v !== null);
  const avgWorkersAt5m = round1(avg(w5Vals));

  const deltaSq =
    prev5.length > 0
      ? round1(avg(recent5.map((r) => r.sq)) - avg(prev5.map((r) => r.sq)))
      : 0;
  const deltaApm =
    prev5.length > 0
      ? round1(avg(recent5.map((r) => r.apm)) - avg(prev5.map((r) => r.apm)))
      : 0;
  const deltaSupplyBlockPct =
    prev5.length > 0
      ? round1(
          avg(recent5.map((r) => r.supplyBlockPct)) - avg(prev5.map((r) => r.supplyBlockPct)),
        )
      : 0;
  const r5W5 = recent5.map((r) => r.workersAt5m).filter((v): v is number => v !== null);
  const p5W5 = prev5.map((r) => r.workersAt5m).filter((v): v is number => v !== null);
  const deltaWorkersAt5m =
    r5W5.length > 0 && p5W5.length > 0 ? round1(avg(r5W5) - avg(p5W5)) : 0;

  // Matchup Matrix (strictly canonical T/Z/P matchups when filtered by specific race)
  const matchupCounts = new Map<string, { games: number; wins: number; losses: number }>();
  const raceMatchupSeed: Record<string, string[]> = {
    Terran: ["TvT", "TvZ", "TvP"],
    Zerg: ["ZvT", "ZvZ", "ZvP"],
    Protoss: ["PvT", "PvZ", "PvP"],
  };
  if (raceMatchupSeed[raceFilter]) {
    for (const mCode of raceMatchupSeed[raceFilter]) {
      matchupCounts.set(mCode, { games: 0, wins: 0, losses: 0 });
    }
  }
  for (const r of rows) {
    // Normalize matchup from player's POV (e.g. if player is Terran vs Zerg -> TvZ)
    let key = r.matchup;
    const prefix = r.race === "Terran" ? "T" : r.race === "Zerg" ? "Z" : r.race === "Protoss" ? "P" : "R";
    if (key.length === 3 && key[1] === "v" && key[0] !== prefix && key[2] === prefix) {
      key = `${prefix}v${key[0]}`;
    }
    if (raceMatchupSeed[raceFilter] && !raceMatchupSeed[raceFilter].includes(key)) {
      continue;
    }
    const cur = matchupCounts.get(key) ?? { games: 0, wins: 0, losses: 0 };
    cur.games += 1;
    if (r.result === "Win") cur.wins += 1;
    else if (r.result === "Loss") cur.losses += 1;
    matchupCounts.set(key, cur);
  }
  const matchupMatrix = Array.from(matchupCounts.entries())
    .map(([matchup, s]) => ({
      matchup,
      games: s.games,
      wins: s.wins,
      losses: s.losses,
      winratePct: s.wins + s.losses > 0 ? round1((s.wins / (s.wins + s.losses)) * 100) : 0,
    }))
    .sort((a, b) => b.games - a.games || a.matchup.localeCompare(b.matchup));

  // Race-specific Macro Metrics (Terran SCV/MULE, Zerg Drone/Overlord, Protoss Probe/Chrono)
  const w7Vals = rows.map((r) => r.workersAt7m).filter((v): v is number => v !== null);
  const avgWorkersAt7m = w7Vals.length > 0 ? round1(avg(w7Vals)) : 0;
  const unspentVals = rows.map((r) => r.unspentEarly).filter((v): v is number => v !== null);
  const avgUnspentEarly = unspentVals.length > 0 ? Math.round(avg(unspentVals)) : 0;

  const raceSpecificMetrics: RaceSpecificMetricDTO[] = [];
  if (raceFilter === "Terran") {
    raceSpecificMetrics.push(
      {
        key: "scv_5m",
        labelVi: "Nhịp SCV @ 05:00",
        labelEn: "SCV Pace @ 05:00",
        value: avgWorkersAt5m > 0 ? `${avgWorkersAt5m} SCV` : "—",
        hintVi: "Chuẩn Macro: >= 36–40 SCV (Timing: >= 32)",
        hintEn: "Macro target: >= 36–40 SCVs (Timing: >= 32)",
      },
      {
        key: "orbital_spend",
        labelVi: "Hiệu suất MULE / SQ",
        labelEn: "Orbital MULE / SQ",
        value: rows.length > 0 ? `SQ ${avgSq}` : "—",
        hintVi: avgUnspentEarly > 0 ? `Khoáng tồn đầu trận TB: ${avgUnspentEarly}` : "Đều MULE + xoay vòng Barracks/Factory",
        hintEn: avgUnspentEarly > 0 ? `Avg early unspent minerals: ${avgUnspentEarly}` : "Consistent MULEs + Barracks/Factory cycles",
      },
      {
        key: "depot_block",
        labelVi: "Kẹt Supply Depot",
        labelEn: "Depot Supply Block",
        value: rows.length > 0 ? `${avgSupplyBlockPct}%` : "—",
        hintVi: "Mục tiêu Diamond+: < 6% thời lượng trận",
        hintEn: "Diamond+ goal: < 6% of match duration",
      },
    );
  } else if (raceFilter === "Zerg") {
    raceSpecificMetrics.push(
      {
        key: "drone_5m",
        labelVi: "Tốc độ Drone @ 05:00",
        labelEn: "Drone Count @ 05:00",
        value: avgWorkersAt5m > 0 ? `${avgWorkersAt5m} Drones` : "—",
        hintVi: "Chuẩn Macro Zerg: >= 45–52 Drones",
        hintEn: "Zerg Macro target: >= 45–52 Drones",
      },
      {
        key: "drone_7m",
        labelVi: "Mốc Drone @ 07:00",
        labelEn: "Drone Count @ 07:00",
        value: avgWorkersAt7m > 0 ? `${avgWorkersAt7m} Drones` : "—",
        hintVi: "Mục tiêu 3-Base Saturation: >= 62–66 Drones",
        hintEn: "3-Base saturation goal: >= 62–66 Drones",
      },
      {
        key: "overlord_block",
        labelVi: "Kẹt Overlord / Inject",
        labelEn: "Overlord Block / Larva",
        value: rows.length > 0 ? `${avgSupplyBlockPct}%` : "—",
        hintVi: "Đặt sẵn Overlord trước mỗi nhịp nở Larva",
        hintEn: "Pre-queue Overlords before each Inject pop",
      },
    );
  } else if (raceFilter === "Protoss") {
    raceSpecificMetrics.push(
      {
        key: "probe_5m",
        labelVi: "Nhịp Probe @ 05:00",
        labelEn: "Probe Pace @ 05:00",
        value: avgWorkersAt5m > 0 ? `${avgWorkersAt5m} Probes` : "—",
        hintVi: "Chuẩn Macro (Chrono Nexus): >= 40–46 Probes",
        hintEn: "Macro target (Chrono Nexus): >= 40–46 Probes",
      },
      {
        key: "chrono_spend",
        labelVi: "Hiệu suất Chrono / SQ",
        labelEn: "Chrono / Spending (SQ)",
        value: rows.length > 0 ? `SQ ${avgSq}` : "—",
        hintVi: avgUnspentEarly > 0 ? `Khoáng tồn đầu trận TB: ${avgUnspentEarly}` : "Đều Warp-in & Chrono Boost",
        hintEn: avgUnspentEarly > 0 ? `Avg early unspent minerals: ${avgUnspentEarly}` : "Consistent Warp-ins & Chrono Boost",
      },
      {
        key: "pylon_block",
        labelVi: "Kẹt Pylon Supply",
        labelEn: "Pylon Supply Block",
        value: rows.length > 0 ? `${avgSupplyBlockPct}%` : "—",
        hintVi: "Đặt 1 Pylon/vòng Warp-in để giữ < 6% block",
        hintEn: "Build 1 Pylon per Warp-in cycle to stay < 6%",
      },
    );
  }

  // Map Matrix
  const mapCounts = new Map<string, { games: number; wins: number; losses: number }>();
  for (const r of rows) {
    const cur = mapCounts.get(r.mapName) ?? { games: 0, wins: 0, losses: 0 };
    cur.games += 1;
    if (r.result === "Win") cur.wins += 1;
    else if (r.result === "Loss") cur.losses += 1;
    mapCounts.set(r.mapName, cur);
  }
  const mapMatrix = Array.from(mapCounts.entries())
    .map(([mapName, s]) => ({
      mapName,
      games: s.games,
      wins: s.wins,
      losses: s.losses,
      winratePct: s.wins + s.losses > 0 ? round1((s.wins / (s.wins + s.losses)) * 100) : 0,
    }))
    .sort((a, b) => b.games - a.games);

  // Archetype Breakdown
  const archCounts = new Map<string, { category: string; games: number; wins: number }>();
  for (const r of rows) {
    if (!r.archetype) continue;
    const cur = archCounts.get(r.archetype) ?? {
      category: r.archetypeCategory || "unclassified",
      games: 0,
      wins: 0,
    };
    cur.games += 1;
    if (r.result === "Win") cur.wins += 1;
    archCounts.set(r.archetype, cur);
  }
  const archetypeBreakdown = Array.from(archCounts.entries())
    .map(([archetype, s]) => ({
      archetype,
      category: s.category,
      games: s.games,
      wins: s.wins,
      winratePct: s.games > 0 ? round1((s.wins / s.games) * 100) : 0,
      usagePct: rows.length > 0 ? round1((s.games / rows.length) * 100) : 0,
    }))
    .sort((a, b) => b.games - a.games);

  // Chronological Trend Series (oldest -> newest)
  const trendSeries = [...rows]
    .reverse()
    .map((r, idx) => ({
      userMatchId: r.userMatchId,
      playedAt: r.playedAt.toISOString(),
      label: `#${idx + 1} ${r.matchup}`,
      mapName: r.mapName,
      matchup: r.matchup,
      race: r.race,
      result: r.result,
      overallScore: r.overallScore,
      macroScore: r.macroScore,
      microScore: r.microScore,
      sq: r.sq,
      apm: round1(r.apm),
    }));

  // Main race & per-race MMR resolution for selected region + race filter
  const primaryProfile = selectedProfile;
  const activeRaceRanks: RaceRankEntryDTO[] = (primaryProfile?.raceRanks ?? []).map((rr) => ({
    race: rr.race,
    mmr: rr.mmr ?? null,
    peakMmr: rr.peakMmr ?? rr.mmr ?? null,
    league: rr.league ?? null,
    wins: rr.wins ?? 0,
    losses: rr.losses ?? 0,
  }));

  const selectedRaceRank =
    raceFilter !== "ALL"
      ? activeRaceRanks.find((r) => r.race.toLowerCase() === raceFilter.toLowerCase()) ?? null
      : activeRaceRanks[0] ?? null;

  let mainRace: Race =
    raceFilter !== "ALL" && ["Terran", "Zerg", "Protoss"].includes(raceFilter)
      ? (raceFilter as Race)
      : primaryProfile?.mainRace ?? "Random";
  if (mainRace === "Random" && rows.length > 0) {
    const raceFreq = new Map<Race, number>();
    for (const r of rows) {
      raceFreq.set(r.race, (raceFreq.get(r.race) ?? 0) + 1);
    }
    const top = Array.from(raceFreq.entries()).sort((a, b) => b[1] - a[1])[0];
    if (top) mainRace = top[0];
  }

  const resolvedMmr =
    raceFilter !== "ALL"
      ? selectedRaceRank?.mmr ?? null
      : primaryProfile?.currentMmr ?? selectedRaceRank?.mmr ?? null;
  const resolvedPeakMmr =
    raceFilter !== "ALL"
      ? selectedRaceRank?.peakMmr ?? selectedRaceRank?.mmr ?? null
      : primaryProfile?.peakMmr ?? selectedRaceRank?.peakMmr ?? null;
  const resolvedLeague =
    raceFilter !== "ALL"
      ? selectedRaceRank?.league ??
        (rows.length > 0 ? scoreToRankSummary(avgOverallScore).displayLabel : null)
      : primaryProfile?.currentLeague ??
        selectedRaceRank?.league ??
        (rows.length > 0 ? scoreToRankSummary(avgOverallScore).displayLabel : null);

  const agentDevices = (user.agentTokens ?? [])
    .filter((t) => !t.revokedAt)
    .map((t) => serializeAgentDevice(t));
  const agentLiveState = pickLiveAgentState(agentDevices.map((d) => d.status));

  let activeDrill = user.activeDrill?.metricKey && user.activeDrill?.title
    ? {
        title: user.activeDrill.title,
        metricKey: user.activeDrill.metricKey,
        targetValue: user.activeDrill.targetValue,
        howToPractice: user.activeDrill.howToPractice,
        nextGamesGoal: user.activeDrill.nextGamesGoal,
        remainingGames: user.activeDrill.remainingGames,
        history: (user.activeDrill.history ?? []).map((h) => ({
          userMatchId: h.userMatchId,
          mapName: h.mapName,
          matchup: h.matchup,
          actualValue: h.actualValue,
          passed: h.passed,
          playedAt: new Date(h.playedAt).toISOString(),
        })),
      }
    : null;

  // Auto-bootstrap activeDrill if user already has analyzed matches but no activeDrill persisted yet
  if (!activeDrill && allRows.length > 0) {
    const lowerIsBetterKeys = new Set([
      "supply_block_before_6m_sec",
      "total_supply_block_sec",
      "avg_unspent_minerals_early",
    ]);

    // Find newest COMPLETED analysis that has an AI primary_drill
    let seedDrill:
      | {
          title: string;
          metricKey: "workers_at_5m" | "workers_at_7m" | "supply_block_before_6m_sec" | "total_supply_block_sec" | "spending_quotient" | "avg_unspent_minerals_early" | "macro_mechanic_efficiency_pct";
          targetValue: number;
          howToPractice: string;
          nextGamesGoal: string;
        }
      | null = null;

    for (const r of allRows) {
      const um = userMatches.find((x) => String(x._id) === r.userMatchId);
      if (!um) continue;
      const ana =
        analysisMap.get(`${String(um.matchId)}:${um.perspectivePlayerSlot}:${um.preferredLocale}`) ??
        analysisMap.get(`${String(um.matchId)}:${um.perspectivePlayerSlot}`);
      if (ana?.aiReport?.primary_drill?.metric_key) {
        const pd = ana.aiReport.primary_drill;
        seedDrill = {
          title: pd.title,
          metricKey: pd.metric_key,
          targetValue: pd.target_value,
          howToPractice: pd.how_to_practice,
          nextGamesGoal: pd.next_games_goal,
        };
        break;
      }
    }

    // Fallback deterministic drill from weakest metric if AI report hasn't completed yet
    if (!seedDrill) {
      const isVi = user.preferredLocale !== "en";
      if (avgSupplyBlockPct >= 8) {
        seedDrill = {
          title: isVi ? "Giảm kẹt Supply trước phút 06:00" : "Cut Supply Blocks Before 06:00",
          metricKey: "supply_block_before_6m_sec",
          targetValue: 20,
          howToPractice: isVi
            ? "Đặt sẵn Depot / Overlord / Pylon khi còn trống 6–8 Supply trước mốc 06:00."
            : "Pre-build Depot / Overlord / Pylon with 6–8 supply headroom before 06:00.",
          nextGamesGoal: isVi
            ? "Giữ tổng thời gian kẹt Supply trước 06:00 <= 20 giây trong 3 trận tới."
            : "Keep supply block before 06:00 <= 20s across your next 3 games.",
        };
      } else {
        seedDrill = {
          title: isVi ? "Giữ nhịp đẻ dân mượt tới phút 05:00" : "Smooth Worker Pace to 05:00",
          metricKey: "workers_at_5m",
          targetValue: 35,
          howToPractice: isVi
            ? "Giữ chu kỳ sản xuất dân đều đặn không nghỉ giữa các pha điều quân đầu trận."
            : "Maintain uninterrupted worker production during early-game micro.",
          nextGamesGoal: isVi
            ? "Đạt tối thiểu 35 dân ở mốc 05:00 trong 3 trận tới."
            : "Reach at least 35 workers by 05:00 in your next 3 games.",
        };
      }
    }

    // Backfill up to 3 most recent matches that have this metric to show live drill progress immediately
    const recentForDrill = allRows.slice(0, 3).reverse();
    const historyEntries: Array<{
      userMatchId: string;
      mapName: string;
      matchup: string;
      actualValue: number;
      passed: boolean;
      playedAt: Date;
    }> = [];

    for (const r of recentForDrill) {
      const um = userMatches.find((x) => String(x._id) === r.userMatchId);
      if (!um) continue;
      const ana =
        analysisMap.get(`${String(um.matchId)}:${um.perspectivePlayerSlot}:${um.preferredLocale}`) ??
        analysisMap.get(`${String(um.matchId)}:${um.perspectivePlayerSlot}`);
      const mVal = ana?.deterministicSummary?.layer2_benchmark_comparison?.metrics?.[seedDrill.metricKey]?.actual;
      if (typeof mVal === "number" && Number.isFinite(mVal)) {
        const passed = lowerIsBetterKeys.has(seedDrill.metricKey)
          ? mVal <= seedDrill.targetValue
          : mVal >= seedDrill.targetValue;
        historyEntries.push({
          userMatchId: r.userMatchId,
          mapName: r.mapName,
          matchup: r.matchup,
          actualValue: Math.round(mVal * 10) / 10,
          passed,
          playedAt: r.playedAt,
        });
      }
    }

    const persistedDrill = {
      ...seedDrill,
      remainingGames: Math.max(0, 3 - historyEntries.length),
      history: historyEntries,
    };
    await UserModel.updateOne({ _id: user._id }, { $set: { activeDrill: persistedDrill } }).catch(() => {});

    activeDrill = {
      ...persistedDrill,
      history: historyEntries.map((h) => ({
        ...h,
        playedAt: h.playedAt.toISOString(),
      })),
    };
  }

  // Unified Recent Ladder Matches (~25 items: DB replays with Macro/Micro ranks + Blizzard/SC2 Pulse metadata)
  const replayRecentItems: RecentLadderMatchDTO[] = allRows.slice(0, 20).map((r) => ({
    id: `replay:${r.userMatchId}`,
    hasReplay: true,
    userMatchId: r.userMatchId,
    mapName: r.mapName,
    matchup: r.matchup,
    gameType: "1v1",
    result: r.result,
    playedAt: r.playedAt.toISOString(),
    durationSec: r.durationSec,
    sq: r.sq,
    apm: round1(r.apm),
    overallGrade: r.overallGrade,
    overallScore: r.overallScore,
    macroRank: scoreToRankSummary(r.macroScore),
    microRank: scoreToRankSummary(r.microScore),
    overallRank: scoreToRankSummary(r.overallScore),
    region: r.region,
    replayHash: r.replayHash,
    source: "replay",
  }));

  const externalRecentItems: RecentLadderMatchDTO[] = [];
  for (const ext of user.recentExternalMatches ?? []) {
    const extRegion = (ext.region || (ext.externalKey.startsWith("bnet:") ? ext.externalKey.split(":")[1] : "US") || "US").toUpperCase();
    if (regionFilter !== "ALL" && extRegion !== regionFilter) {
      continue;
    }
    const extTime = new Date(ext.playedAt).getTime();
    const extMapNorm = (ext.mapName || "").trim().toLowerCase();
    // Deduplicate if an uploaded replay already matches same map within ±12 minutes
    const alreadyUploaded = replayRecentItems.some((rep) => {
      const repTime = new Date(rep.playedAt).getTime();
      const sameMap = rep.mapName.trim().toLowerCase() === extMapNorm;
      return sameMap && Math.abs(repTime - extTime) <= 12 * 60 * 1000;
    });
    if (alreadyUploaded) continue;

    externalRecentItems.push({
      id: ext.externalKey,
      hasReplay: false,
      userMatchId: null,
      mapName: ext.mapName,
      matchup: ext.matchup || "1v1",
      gameType: ext.gameType || "1v1",
      result: ext.result,
      playedAt: new Date(ext.playedAt).toISOString(),
      durationSec: null,
      sq: null,
      apm: null,
      overallGrade: null,
      overallScore: null,
      macroRank: null,
      microRank: null,
      overallRank: null,
      region: extRegion,
      replayHash: null,
      source: ext.source,
    });
  }

  const recentMatches = [...replayRecentItems, ...externalRecentItems]
    .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime())
    .slice(0, 25);

  return {
    profile: {
      userId: String(user._id),
      displayName: user.displayName,
      sc2CharacterName: user.sc2CharacterName,
      battleTag: user.battleTag ?? null,
      authProvider: user.authProvider,
      region: displayRegion,
      availableRegions,
      mainRace,
      currentMmr: resolvedMmr,
      peakMmr: resolvedPeakMmr,
      currentLeague: resolvedLeague,
      activeRaceRanks,
      sc2Profiles: (user.sc2Profiles ?? []).map((p) => ({
        region: p.region,
        realm: p.realm,
        profileId: p.profileId,
        characterName: p.characterName,
        sc2PulseCharId: p.sc2PulseCharId ?? null,
        mainRace: p.mainRace,
        currentMmr: p.currentMmr ?? null,
        peakMmr: p.peakMmr ?? null,
        currentLeague: p.currentLeague ?? null,
        raceRanks: (p.raceRanks ?? []).map((rr) => ({
          race: rr.race,
          mmr: rr.mmr ?? null,
          peakMmr: rr.peakMmr ?? rr.mmr ?? null,
          league: rr.league ?? null,
          wins: rr.wins ?? 0,
          losses: rr.losses ?? 0,
        })),
        lastSyncedAt: p.lastSyncedAt ? new Date(p.lastSyncedAt).toISOString() : null,
      })),
      agentDevices,
      agentLiveState,
      coachingShareCode: user.coachingShareCode ?? null,
    },
    filters: {
      range,
      race: raceFilter,
      region: regionFilter,
    },
    kpis: {
      totalMatches: rows.length,
      wins,
      losses,
      winratePct,
      streak: { type: streakType, count: streakCount },
      recentForm,
      avgRanks: {
        overall: scoreToRankSummary(avgOverallScore),
        macro: scoreToRankSummary(avgMacroScore),
        micro: scoreToRankSummary(avgMicroScore),
      },
      coreMetrics: {
        avgSq,
        deltaSq,
        avgApm,
        deltaApm,
        avgSupplyBlockPct,
        deltaSupplyBlockPct,
        avgWorkersAt5m,
        deltaWorkersAt5m,
      },
      raceSpecificMetrics,
      activeDrill,
    },
    matchupMatrix,
    mapMatrix,
    archetypeBreakdown,
    trendSeries,
    recentMatches,
    updatedAt: new Date().toISOString(),
  };
}
