import mongoose, { Schema, type Document, type Types } from "mongoose";
import {
  ANALYSIS_SCHEMA_VERSION,
  type AiCoachReportDTO,
  type AnalysisStatus,
  type DeterministicSummaryDTO,
  type Locale,
  type MinimapAssetDTO,
} from "@tzp/shared-types";

/**
 * Per-(match, perspectiveSlot, locale) analysis cache.
 * Unique index `{ matchId: 1, perspectivePlayerSlot: 1, locale: 1 }` ensures P1/P2
 * and vi/en analyses coexist cleanly with zero overwrite conflicts.
 */
export interface IReplayAnalysis extends Document {
  matchId: Types.ObjectId;
  perspectivePlayerSlot: 1 | 2;
  locale: Locale;
  status: AnalysisStatus;
  schemaVersion: string;
  parserVersion: string;
  promptVersion: string;
  modelUsed?: string;
  deterministicSummary?: DeterministicSummaryDTO;
  aiReport?: AiCoachReportDTO;
  minimapAssets: MinimapAssetDTO[];
  validationWarnings: string[];
  tokenUsage?: {
    inputTokens: number;
    outputTokens: number;
    latencyMs?: number;
  };
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ReplayAnalysisSchema = new Schema<IReplayAnalysis>(
  {
    matchId: { type: Schema.Types.ObjectId, ref: "Match", required: true },
    perspectivePlayerSlot: { type: Number, enum: [1, 2], required: true },
    locale: { type: String, enum: ["vi", "en"], required: true, default: "vi" },
    status: {
      type: String,
      enum: ["QUEUED", "AI_ANALYZING", "COMPLETED", "FAILED"],
      default: "QUEUED",
    },
    schemaVersion: { type: String, default: ANALYSIS_SCHEMA_VERSION },
    parserVersion: { type: String, default: "0.3.0" },
    promptVersion: { type: String, default: "v2.0-synced-rank" },
    modelUsed: { type: String },
    deterministicSummary: { type: Schema.Types.Mixed },
    aiReport: { type: Schema.Types.Mixed },
    minimapAssets: { type: Schema.Types.Mixed, default: [] },
    validationWarnings: { type: [String], default: [] },
    tokenUsage: {
      inputTokens: Number,
      outputTokens: Number,
      latencyMs: Number,
    },
    errorMessage: { type: String },
  },
  { timestamps: true },
);

ReplayAnalysisSchema.index(
  { matchId: 1, perspectivePlayerSlot: 1, locale: 1 },
  { unique: true },
);

export const ReplayAnalysisModel = mongoose.model<IReplayAnalysis>(
  "ReplayAnalysis",
  ReplayAnalysisSchema,
);
