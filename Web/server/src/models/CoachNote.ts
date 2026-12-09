import mongoose, { Schema, type Document, type Types } from "mongoose";
import type { NoteCategory, Severity } from "@tzp/shared-types";

export interface ICoachNote extends Document {
  userMatchId: Types.ObjectId;
  matchId: Types.ObjectId;
  authorId?: Types.ObjectId;
  authorType: "ai" | "coach" | "player";
  authorName: string;
  timestampSec: number;
  category: NoteCategory;
  severity: Severity;
  title: string;
  body: string;
  linkedFaultId?: string;
  createdAt: Date;
}

const CoachNoteSchema = new Schema<ICoachNote>(
  {
    userMatchId: { type: Schema.Types.ObjectId, ref: "UserMatch", required: true, index: true },
    matchId: { type: Schema.Types.ObjectId, ref: "Match", required: true },
    authorId: { type: Schema.Types.ObjectId, ref: "User" },
    authorType: { type: String, enum: ["ai", "coach", "player"], required: true },
    authorName: { type: String, required: true },
    timestampSec: { type: Number, required: true, min: 0 },
    category: {
      type: String,
      enum: ["macro", "supply", "micro", "positioning", "scouting", "decision"],
      default: "decision",
    },
    severity: { type: String, enum: ["critical", "warning", "positive"], default: "warning" },
    title: { type: String, required: true },
    body: { type: String, required: true },
    linkedFaultId: { type: String },
  },
  { timestamps: true },
);

CoachNoteSchema.index({ userMatchId: 1, timestampSec: 1 });

export const CoachNoteModel = mongoose.model<ICoachNote>("CoachNote", CoachNoteSchema);
