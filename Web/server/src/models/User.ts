import mongoose, { Schema, type Document } from "mongoose";
import type { AgentDeviceState, AgentScope, DrillMetricKey, Locale, Race } from "@tzp/shared-types";

export interface IActiveDrill {
  title: string;
  metricKey: DrillMetricKey;
  targetValue: number;
  howToPractice: string;
  nextGamesGoal: string;
  remainingGames: number;
  history: Array<{
    userMatchId: string;
    mapName: string;
    matchup: string;
    actualValue: number;
    passed: boolean;
    playedAt: Date;
  }>;
}

export interface IRaceRankEntry {
  race: Race;
  mmr?: number;
  peakMmr?: number;
  league?: string;
  wins: number;
  losses: number;
}

export interface ISc2Profile {
  region: "US" | "EU" | "KR" | "CN";
  realm: number;
  profileId: string;
  characterName: string;
  sc2PulseCharId?: number;
  mainRace: Race;
  currentMmr?: number;
  peakMmr?: number;
  currentLeague?: string;
  raceRanks?: IRaceRankEntry[];
  lastSyncedAt?: Date;
  /** Provenance of the profileId: Blizzard SC2 Profile ID vs SC2 Pulse character ID. */
  idSource?: "blizzard" | "sc2pulse";
}

export interface IAgentToken {
  tokenId: string;
  deviceName: string;
  tokenHash: string; // SHA-256 hex digest; raw token is never stored
  scopes: AgentScope[];
  status: AgentDeviceState;
  lastSeenAt: Date;
  createdAt: Date;
  revokedAt?: Date;
}

export interface IExternalLadderMatch {
  externalKey: string;
  mapName: string;
  matchup: string;
  gameType: string;
  region?: "US" | "EU" | "KR" | "CN";
  result: "Win" | "Loss" | "Tie" | "Unknown";
  playedAt: Date;
  source: "blizzard" | "sc2pulse";
}

export interface IUser extends Document {
  bnetId?: string;
  battleTag?: string;
  displayName: string;
  sc2CharacterName: string;
  authProvider: "guest" | "battlenet";
  role: "player" | "coach" | "admin";
  preferredLocale: Locale;
  coachingShareCode?: string;
  sc2Profiles: ISc2Profile[];
  recentExternalMatches: IExternalLadderMatch[];
  agentTokens: IAgentToken[];
  activeDrill?: IActiveDrill;
  desktopLiveState?: {
    state: AgentDeviceState;
    updatedAt: Date;
  };
  quota: {
    plan: "free" | "pro" | "coach";
    dailyAiCount: number;
    quotaResetAt: Date;
  };
  betaApproved: boolean;
  betaInviteCodeUsed: string | null;
  aiQuotaUsage: {
    utcDate: string;
    count: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    bnetId: { type: String, unique: true, sparse: true },
    battleTag: { type: String },
    displayName: { type: String, required: true, trim: true },
    sc2CharacterName: { type: String, required: true, trim: true },
    authProvider: { type: String, enum: ["guest", "battlenet"], default: "guest" },
    role: { type: String, enum: ["player", "coach", "admin"], default: "player" },
    preferredLocale: { type: String, enum: ["vi", "en"], default: "en" },
    coachingShareCode: { type: String, unique: true, sparse: true },
    sc2Profiles: {
      type: [
        {
          region: { type: String, enum: ["US", "EU", "KR", "CN"], default: "US" },
          realm: { type: Number, default: 1 },
          profileId: { type: String, required: true },
          characterName: { type: String, required: true },
          sc2PulseCharId: { type: Number },
          mainRace: {
            type: String,
            enum: ["Terran", "Zerg", "Protoss", "Random"],
            default: "Random",
          },
          currentMmr: { type: Number },
          peakMmr: { type: Number },
          currentLeague: { type: String },
          raceRanks: {
            type: [
              {
                race: {
                  type: String,
                  enum: ["Terran", "Zerg", "Protoss", "Random"],
                  required: true,
                },
                mmr: { type: Number },
                peakMmr: { type: Number },
                league: { type: String },
                wins: { type: Number, default: 0 },
                losses: { type: Number, default: 0 },
              },
            ],
            default: [],
          },
          lastSyncedAt: { type: Date },
          idSource: { type: String, enum: ["blizzard", "sc2pulse"], default: "blizzard" },
        },
      ],
      default: [],
    },
    recentExternalMatches: {
      type: [
        {
          externalKey: { type: String, required: true },
          mapName: { type: String, required: true },
          matchup: { type: String, default: "1v1" },
          gameType: { type: String, default: "1v1" },
          region: { type: String, enum: ["US", "EU", "KR", "CN"], default: "US" },
          result: { type: String, enum: ["Win", "Loss", "Tie", "Unknown"], default: "Unknown" },
          playedAt: { type: Date, required: true },
          source: { type: String, enum: ["blizzard", "sc2pulse"], default: "blizzard" },
        },
      ],
      default: [],
    },
    agentTokens: {
      type: [
        {
          tokenId: { type: String, required: true },
          deviceName: { type: String, required: true },
          tokenHash: { type: String, required: true },
          scopes: {
            type: [String],
            enum: ["agent:scout", "agent:upload"],
            default: ["agent:scout", "agent:upload"],
          },
          status: {
            type: String,
            enum: ["ONLINE", "IDLE", "LOADING", "IN_GAME", "OFFLINE"],
            default: "ONLINE",
          },
          lastSeenAt: { type: Date, default: () => new Date() },
          createdAt: { type: Date, default: () => new Date() },
          revokedAt: { type: Date },
        },
      ],
      default: [],
    },
    activeDrill: {
      title: String,
      metricKey: String,
      targetValue: Number,
      howToPractice: String,
      nextGamesGoal: String,
      remainingGames: { type: Number, default: 3 },
      history: [
        {
          userMatchId: String,
          mapName: String,
          matchup: String,
          actualValue: Number,
          passed: Boolean,
          playedAt: Date,
        },
      ],
    },
    desktopLiveState: {
      state: {
        type: String,
        enum: ["ONLINE", "IDLE", "LOADING", "IN_GAME", "OFFLINE"],
        default: "OFFLINE",
      },
      updatedAt: { type: Date, default: () => new Date() },
    },
    quota: {
      plan: { type: String, enum: ["free", "pro", "coach"], default: "free" },
      dailyAiCount: { type: Number, default: 0 },
      quotaResetAt: { type: Date, default: () => new Date() },
    },
    betaApproved: { type: Boolean, default: false },
    betaInviteCodeUsed: { type: String, default: null },
    aiQuotaUsage: {
      utcDate: { type: String, default: "" },
      count: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

UserSchema.index({ "agentTokens.tokenHash": 1 });

export const UserModel = mongoose.model<IUser>("User", UserSchema);
