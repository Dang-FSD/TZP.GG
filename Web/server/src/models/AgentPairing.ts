import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface IAgentPairing extends Document {
  code: string;
  userId: Types.ObjectId;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
}

const AgentPairingSchema = new Schema<IAgentPairing>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// MongoDB TTL index auto-cleans expired pairing codes
AgentPairingSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AgentPairingModel = mongoose.model<IAgentPairing>("AgentPairing", AgentPairingSchema);
