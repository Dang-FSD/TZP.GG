import mongoose, { Schema, type Document } from "mongoose";
import type { MatchPlayerDTO, ParseStatus, TelemetrySeriesDTO } from "@tzp/shared-types";

/**
 * Immutable shared replay record.
 * Strictly contains NO user ownership, NO fixed perspective flag, and NO share ACL.
 * Per-user POV and sharing live independently in `user_matches`.
 */
export interface IMatch extends Document {
  replayHash: string;
  r2ObjectKey: string;
  fileSizeBytes: number;
  parserEngine: "zephyrus" | "sc2reader" | "s2protocol" | "synthetic";
  parseStatus: ParseStatus;
  parseError?: string;
  metadata: {
    playedAt: Date;
    mapName: string;
    gameVersion: string;
    durationSec: number;
    matchup: string;
    gameType: "1v1" | "custom";
    region: string;
  };
  players: MatchPlayerDTO[];
  telemetrySeries: TelemetrySeriesDTO;
  createdAt: Date;
  updatedAt: Date;
}

const PlayerSeriesSubSchema = new Schema(
  {
    workers: { type: [Number], default: [] },
    armyValue: { type: [Number], default: [] },
    unspentMinerals: { type: [Number], default: [] },
    unspentGas: { type: [Number], default: [] },
    supplyUsed: { type: [Number], default: [] },
    supplyCap: { type: [Number], default: [] },
    apm: { type: [Number], default: [] },
  },
  { _id: false },
);

const MatchSchema = new Schema<IMatch>(
  {
    replayHash: { type: String, required: true, unique: true, index: true },
    r2ObjectKey: { type: String, required: true },
    fileSizeBytes: { type: Number, required: true, default: 0 },
    parserEngine: {
      type: String,
      enum: ["zephyrus", "sc2reader", "s2protocol", "synthetic"],
      default: "sc2reader",
    },
    parseStatus: {
      type: String,
      enum: ["UPLOADING", "QUEUED", "PARSING", "PARSED", "FAILED"],
      default: "UPLOADING",
      index: true,
    },
    parseError: { type: String },
    metadata: {
      playedAt: { type: Date, default: () => new Date() },
      mapName: { type: String, default: "Pending Parse" },
      gameVersion: { type: String, default: "unknown" },
      durationSec: { type: Number, default: 0 },
      matchup: { type: String, default: "XvX" },
      gameType: { type: String, enum: ["1v1", "custom"], default: "1v1" },
      region: { type: String, default: "US" },
    },
    players: {
      type: [
        new Schema(
          {
            slotId: { type: Number, enum: [1, 2], required: true },
            name: { type: String, required: true },
            clanTag: { type: String },
            race: { type: String, default: "Random" },
            result: { type: String, default: "Unknown" },
            mmr: { type: Number },
            league: { type: String },
            apm: { type: Number, default: 0 },
            epm: { type: Number, default: 0 },
            spendingQuotient: { type: Number, default: 0 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    telemetrySeries: {
      timestampsSec: { type: [Number], default: [] },
      p1: { type: PlayerSeriesSubSchema, default: () => ({}) },
      p2: { type: PlayerSeriesSubSchema, default: () => ({}) },
      supplyBlockIntervals: {
        type: [
          new Schema(
            {
              slotId: { type: Number, enum: [1, 2], required: true },
              startSec: { type: Number, required: true },
              endSec: { type: Number, required: true },
            },
            { _id: false },
          ),
        ],
        default: [],
      },
    },
  },
  { timestamps: true },
);

MatchSchema.index({ parseStatus: 1, updatedAt: 1 });

export const MatchModel = mongoose.model<IMatch>("Match", MatchSchema);
