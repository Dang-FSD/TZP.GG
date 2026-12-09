import mongoose, { Schema, type Document } from "mongoose";

/**
 * MongoDB TTL cache (30 min) for SC2 Pulse API responses.
 * Replaces Redis in Phase 2 Solo MVP with zero extra infrastructure.
 */
export interface ISc2PulseCache extends Document {
  cacheKey: string;
  payload: unknown;
  createdAt: Date;
}

const Sc2PulseCacheSchema = new Schema<ISc2PulseCache>({
  cacheKey: { type: String, required: true, unique: true },
  payload: { type: Schema.Types.Mixed, required: true },
  createdAt: { type: Date, default: () => new Date(), expires: 1800 }, // 30-min TTL
});

export const Sc2PulseCacheModel = mongoose.model<ISc2PulseCache>(
  "Sc2PulseCache",
  Sc2PulseCacheSchema,
);
