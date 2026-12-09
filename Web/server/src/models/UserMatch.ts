import mongoose, { Schema, type Document, type Types } from "mongoose";
import type { Locale, ShareVisibility } from "@tzp/shared-types";

/**
 * Per-user ownership, POV slot, and independent share ACL for a shared Match.
 * Allows both players (or Coach & student) to upload the same .SC2Replay without
 * overwriting each other's perspective or privacy settings.
 */
export interface IUserMatch extends Document {
  userId: Types.ObjectId;
  matchId: Types.ObjectId;
  perspectivePlayerSlot: 1 | 2;
  preferredLocale: Locale;
  source: "manual_web" | "local_agent";
  share: {
    shareId: string;
    visibility: ShareVisibility;
    allowReplayDownload: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const UserMatchSchema = new Schema<IUserMatch>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    matchId: { type: Schema.Types.ObjectId, ref: "Match", required: true },
    perspectivePlayerSlot: { type: Number, enum: [1, 2], required: true, default: 1 },
    preferredLocale: { type: String, enum: ["vi", "en"], default: "vi" },
    source: { type: String, enum: ["manual_web", "local_agent"], default: "manual_web" },
    share: {
      shareId: { type: String, required: true, unique: true },
      visibility: { type: String, enum: ["public", "unlisted", "private"], default: "unlisted" },
      allowReplayDownload: { type: Boolean, default: true },
    },
  },
  { timestamps: true },
);

UserMatchSchema.index({ userId: 1, matchId: 1 }, { unique: true });
UserMatchSchema.index({ userId: 1, createdAt: -1 });

export const UserMatchModel = mongoose.model<IUserMatch>("UserMatch", UserMatchSchema);
