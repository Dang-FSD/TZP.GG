import {
  AiCoachReportSchema,
  DeterministicSummarySchema,
  type AiCoachReportDTO,
  type DeterministicSummaryDTO,
  type Locale,
  type MatchPlayerDTO,
  type TelemetrySeriesDTO,
} from "@tzp/shared-types";
import { env } from "../../config/env.js";

export interface PythonMinimapImage {
  engagement_id: string;
  timestamp_sec: number;
  end_sec: number;
  png_base64: string;
  trade_ratio: number;
  player_lost_value: number;
  opponent_lost_value: number;
  top_units_lost: string[];
  location_hint: string;
}

export interface PythonParseResponse {
  parsed: {
    replay_hash: string;
    parser_engine: "zephyrus" | "sc2reader" | "s2protocol" | "synthetic";
    map_name: string;
    game_version: string;
    played_at: string | null;
    duration_sec: number;
    matchup: string;
    region: string;
    players: Record<
      "1" | "2",
      {
        slot_id: 1 | 2;
        name: string;
        clan_tag?: string | null;
        race: "Terran" | "Zerg" | "Protoss" | "Random";
        result: "Win" | "Loss" | "Tie" | "Unknown";
        mmr?: number | null;
        league?: string | null;
        apm: number;
        epm: number;
        spending_quotient: number;
        timeline: Array<{
          sec: number;
          workers: number;
          army_value_minerals: number;
          army_value_gas: number;
          unspent_minerals: number;
          unspent_gas: number;
          supply_used: number;
          supply_cap: number;
          apm: number;
        }>;
        supply_blocks: Array<{ start_sec: number; end_sec: number }>;
      }
    >;
  };
  perspective_slot_used: 1 | 2;
  locale: Locale;
  summary: DeterministicSummaryDTO;
  summary_size_bytes: number;
  minimap_images?: PythonMinimapImage[];
  coach: {
    ai_report: AiCoachReportDTO;
    model_used: string;
    input_tokens: number;
    output_tokens: number;
    validation_warnings: string[];
  } | null;
}

/** Fire-and-forget non-blocking wake-up ping for Dual Cold-Start mitigation on free tiers. */
export function wakeParserServiceNonBlocking(): void {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  fetch(`${env.PARSER_SERVICE_URL}/health`, { signal: controller.signal })
    .catch(() => {
      // Intentionally swallow cold-start timeout; the request still triggers spin-up
    })
    .finally(() => clearTimeout(timer));
}

export async function checkParserHealth(): Promise<{ reachable: boolean; details?: unknown }> {
  try {
    const resp = await fetch(`${env.PARSER_SERVICE_URL}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!resp.ok) return { reachable: false };
    return { reachable: true, details: await resp.json() };
  } catch {
    return { reachable: false };
  }
}

function scoreToGrade(score: number): AiCoachReportDTO["overall_grade"] {
  if (score >= 90) return "S";
  if (score >= 80) return "A";
  if (score >= 68) return "B";
  if (score >= 55) return "C";
  if (score >= 42) return "D";
  return "F";
}

function syncDrillGoalTarget(goalText: string, targetValue: number): { text: string; fixed: boolean } {
  const targetStr = Number.isInteger(targetValue) ? String(targetValue) : targetValue.toFixed(1);
  const escaped = targetStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const exactRe = new RegExp(`(?<![\\d:])${escaped}(?![\\d:])`);
  if (exactRe.test(goalText)) return { text: goalText, fixed: false };

  let replaced = false;
  const updated = goalText.replace(/\b\d+(?:\.\d+)?\b/g, (token, offset: number) => {
    if (replaced) return token;
    const before = goalText.slice(Math.max(0, offset - 8), offset).toLowerCase();
    const after = goalText.slice(offset + token.length, offset + token.length + 14).toLowerCase();
    if (before.endsWith(":") || after.startsWith(":")) return token;
    if (token === "3" && /^\s*(trận|ván|games?|ladder|next)/i.test(after)) return token;
    if (/(phút|min|minute)\s*$/i.test(before) && (token === "5" || token === "6" || token === "7")) {
      return token;
    }
    replaced = true;
    return targetStr;
  });

  if (replaced && updated !== goalText) {
    return { text: updated, fixed: true };
  }
  return { text: `${goalText.replace(/\.$/, "")} (${targetStr}).`, fixed: true };
}

/** Node-side safety validation guaranteeing AI timestamps <= durationSec, score within ±5, and drill target sync. */
export function postValidateAiReport(
  rawReport: unknown,
  durationSec: number,
  deterministicOverallScore?: number,
): { report: AiCoachReportDTO; warnings: string[] } {
  const report = AiCoachReportSchema.parse(rawReport);
  const warnings: string[] = [];
  const cap = Math.max(1, durationSec);

  let overallScore = report.overall_score;
  let overallGrade = report.overall_grade;
  if (typeof deterministicOverallScore === "number" && Number.isFinite(deterministicOverallScore)) {
    const minAllowed = Math.max(0, Math.round(deterministicOverallScore) - 5);
    const maxAllowed = Math.min(100, Math.round(deterministicOverallScore) + 5);
    if (overallScore < minAllowed || overallScore > maxAllowed) {
      const clamped = Math.max(minAllowed, Math.min(maxAllowed, overallScore));
      warnings.push(
        `Node post-validator synced overall_score (${overallScore} -> ${clamped}) within ±5 of deterministic ${Math.round(deterministicOverallScore)}.`,
      );
      overallScore = clamped;
      overallGrade = scoreToGrade(clamped);
    }
  }

  const drillSync = syncDrillGoalTarget(
    report.primary_drill.next_games_goal,
    report.primary_drill.target_value,
  );
  if (drillSync.fixed) {
    warnings.push(
      `Node post-validator synced primary_drill.next_games_goal to target_value=${report.primary_drill.target_value}.`,
    );
  }

  const clampedChain = report.root_cause_chain.map((item) => {
    if (item.timestamp_sec > cap) {
      warnings.push(`Node post-validator clamped root cause ${item.linked_fault_id} to ${cap}s.`);
      return { ...item, timestamp_sec: cap };
    }
    return item;
  });

  const clampedNotes = report.key_timestamps
    .map((item) => {
      if (item.timestamp_sec > cap) {
        warnings.push(`Node post-validator clamped note '${item.label}' to ${cap}s.`);
        return { ...item, timestamp_sec: cap };
      }
      return item;
    })
    .sort((a, b) => a.timestamp_sec - b.timestamp_sec);

  return {
    report: {
      ...report,
      overall_score: overallScore,
      overall_grade: overallGrade,
      primary_drill: {
        ...report.primary_drill,
        next_games_goal: drillSync.text,
      },
      root_cause_chain: clampedChain,
      key_timestamps: clampedNotes,
    },
    warnings,
  };
}

export function mapPythonTelemetryToSeries(parsed: PythonParseResponse["parsed"]): {
  players: MatchPlayerDTO[];
  telemetrySeries: TelemetrySeriesDTO;
} {
  const p1 = parsed.players["1"];
  const p2 = parsed.players["2"];

  const players: MatchPlayerDTO[] = [p1, p2].map((p) => ({
    slotId: p.slot_id,
    name: p.name,
    clanTag: p.clan_tag ?? null,
    race: p.race,
    result: p.result,
    mmr: p.mmr ?? null,
    league: p.league ?? null,
    apm: p.apm,
    epm: p.epm ?? 0,
    spendingQuotient: p.spending_quotient,
  }));

  const len = Math.max(p1.timeline.length, p2.timeline.length);
  const timestampsSec: number[] = [];
  const makeEmpty = () => ({
    workers: [] as number[],
    armyValue: [] as number[],
    unspentMinerals: [] as number[],
    unspentGas: [] as number[],
    supplyUsed: [] as number[],
    supplyCap: [] as number[],
    apm: [] as number[],
  });
  const s1 = makeEmpty();
  const s2 = makeEmpty();

  for (let i = 0; i < len; i++) {
    const pt1 = p1.timeline[Math.min(i, Math.max(0, p1.timeline.length - 1))];
    const pt2 = p2.timeline[Math.min(i, Math.max(0, p2.timeline.length - 1))];
    timestampsSec.push(pt1?.sec ?? pt2?.sec ?? i * 10);

    s1.workers.push(pt1?.workers ?? 0);
    s1.armyValue.push((pt1?.army_value_minerals ?? 0) + (pt1?.army_value_gas ?? 0));
    s1.unspentMinerals.push(pt1?.unspent_minerals ?? 0);
    s1.unspentGas.push(pt1?.unspent_gas ?? 0);
    s1.supplyUsed.push(pt1?.supply_used ?? 0);
    s1.supplyCap.push(pt1?.supply_cap ?? 0);
    s1.apm.push(pt1?.apm ?? 0);

    s2.workers.push(pt2?.workers ?? 0);
    s2.armyValue.push((pt2?.army_value_minerals ?? 0) + (pt2?.army_value_gas ?? 0));
    s2.unspentMinerals.push(pt2?.unspent_minerals ?? 0);
    s2.unspentGas.push(pt2?.unspent_gas ?? 0);
    s2.supplyUsed.push(pt2?.supply_used ?? 0);
    s2.supplyCap.push(pt2?.supply_cap ?? 0);
    s2.apm.push(pt2?.apm ?? 0);
  }

  const supplyBlockIntervals = [
    ...p1.supply_blocks.map((b) => ({ slotId: 1 as const, startSec: b.start_sec, endSec: b.end_sec })),
    ...p2.supply_blocks.map((b) => ({ slotId: 2 as const, startSec: b.start_sec, endSec: b.end_sec })),
  ];

  return {
    players,
    telemetrySeries: { timestampsSec, p1: s1, p2: s2, supplyBlockIntervals },
  };
}

export async function callPythonParseAndCoach(params: {
  buffer: Buffer;
  filename: string;
  perspectiveSlot: 1 | 2;
  playerName?: string;
  locale: Locale;
  runAi: boolean;
}): Promise<PythonParseResponse> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(params.buffer)], { type: "application/octet-stream" });
  form.append("file", blob, params.filename.endsWith(".SC2Replay") ? params.filename : `${params.filename}.SC2Replay`);
  form.append("perspective_slot", String(params.perspectiveSlot));
  if (params.playerName) form.append("player_name", params.playerName);
  form.append("run_ai", params.runAi ? "true" : "false");
  form.append("locale", params.locale);

  const resp = await fetch(`${env.PARSER_SERVICE_URL}/internal/parse`, {
    method: "POST",
    headers: { "X-Internal-Secret": env.INTERNAL_API_SECRET },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Parser service failed (${resp.status}): ${text}`);
  }

  const json = (await resp.json()) as PythonParseResponse;
  DeterministicSummarySchema.parse(json.summary);
  return json;
}

export async function callPythonCoachOnly(params: {
  summary: DeterministicSummaryDTO;
  locale: Locale;
  minimapImages?: PythonMinimapImage[];
}): Promise<{
  aiReport: AiCoachReportDTO;
  modelUsed: string;
  inputTokens: number;
  outputTokens: number;
  validationWarnings: string[];
}> {
  const resp = await fetch(`${env.PARSER_SERVICE_URL}/internal/coach`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Secret": env.INTERNAL_API_SECRET,
    },
    body: JSON.stringify({
      summary: params.summary,
      locale: params.locale,
      minimap_images: params.minimapImages ?? [],
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`AI Coach service failed (${resp.status}): ${text}`);
  }

  const data = (await resp.json()) as {
    ai_report: unknown;
    model_used: string;
    input_tokens: number;
    output_tokens: number;
    validation_warnings: string[];
  };

  const detOverall =
    params.summary.estimated_performance_rank?.overall_score ??
    params.summary.estimated_performance_rank?.score_index;
  const validated = postValidateAiReport(
    data.ai_report,
    params.summary.match_context.duration_sec,
    detOverall,
  );
  return {
    aiReport: validated.report,
    modelUsed: data.model_used,
    inputTokens: data.input_tokens,
    outputTokens: data.output_tokens,
    validationWarnings: [...(data.validation_warnings ?? []), ...validated.warnings],
  };
}
