import type { Grade, Locale } from "./ai-report.schema.js";
import type { AgentDeviceState, ProfileStatsDTO } from "./profile.schema.js";
import type { CoachNoteDTO } from "./replay.schema.js";
import type { ScoutingReportDTO } from "./scouting.schema.js";

export type AnalysisProgressStep =
  | "UPLOADING"
  | "QUEUED"
  | "PARSING"
  | "AI_COACHING"
  | "COMPLETED"
  | "FAILED";

export interface AnalysisProgressPayload {
  userMatchId: string;
  matchId: string;
  step: AnalysisProgressStep;
  progressPct: number;
  message: string;
}

export interface AnalysisCompletedPayload {
  userMatchId: string;
  matchId: string;
  shareId: string;
  locale: Locale;
  overallGrade: Grade;
  overallScore: number;
  headlineVerdict: string;
  autoOpen?: boolean;
}

export interface AnalysisFailedPayload {
  userMatchId: string;
  matchId: string;
  errorCode: string;
  userMessage: string;
}

export interface AgentConnectionPayload {
  tokenId: string;
  deviceName: string;
  state: AgentDeviceState;
  connected: boolean;
  updatedAt: string;
}

export interface LiveScoutingPayload {
  opponentName: string;
  opponentRace: string;
  mapName?: string;
  region: string;
  detectedAt: string;
  scoutingReport: ScoutingReportDTO | null;
  note?: string;
}

export interface ServerToClientEvents {
  "analysis:progress": (payload: AnalysisProgressPayload) => void;
  "analysis:completed": (payload: AnalysisCompletedPayload) => void;
  "analysis:failed": (payload: AnalysisFailedPayload) => void;
  "note:created": (payload: { userMatchId: string; note: CoachNoteDTO }) => void;
  "note:deleted": (payload: { userMatchId: string; noteId: string }) => void;
  "agent:connection_changed": (payload: AgentConnectionPayload) => void;
  "profile:stats_updated": (payload: ProfileStatsDTO) => void;
  "live:scouting": (payload: LiveScoutingPayload) => void;
  "live:match_started": (payload: { status: "IN_GAME_PASSIVE"; startedAt: string }) => void;
}

export interface ClientToServerEvents {
  "room:join_match": (userMatchId: string) => void;
  "room:leave_match": (userMatchId: string) => void;
}
