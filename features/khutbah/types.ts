import type { AppLanguage } from "@/lib/languages";

export type TargetLanguage = AppLanguage["code"];

export interface AudioConfig {
  targetLanguageCodes: string[];
  sampleRate: number;
  chunkDurationMs: number;
  overlapDurationMs: number;
  maxSessionMinutes: number;
  maxQueueDurationMs: number;
  maxSequence: number;
  drainDurationMs: number;
  maxRetries: number;
  requestTimeoutMs: number;
  maxWavBytes: number;
  silenceDetection: boolean;
  transcriptPersistence: boolean;
  adminArchiveNoticeVersion: 1 | null;
}

export interface Segment {
  id: string;
  sequence: number;
  startTimeMs: number;
  endTimeMs: number;
  arabic: string;
  translation: string;
  status: "provisional" | "final" | "unclear";
  isIncomplete: boolean;
  createdAt: string;
}

export interface Gap {
  firstSequence: number;
  lastSequence: number;
  startTimeMs: number;
  endTimeMs: number;
  reason: "silence" | "interrupted" | "queue_overflow" | "upload_failed";
}

export interface ChunkResult {
  sessionId: string;
  sequence: number;
  segments: Segment[];
  gaps?: Gap[];
}

export type SessionStatus =
  | "idle" | "requesting_permission" | "initializing" | "listening"
  | "paused" | "reconnecting" | "stopping" | "completed" | "error";

export interface SessionCredentials { sessionId: string; token: string }

export interface Session {
  sessionId: string;
  targetLanguage: TargetLanguage;
  startedAt: string;
  captureUntil: string;
  expiresAt: string;
  status: "active" | "completed" | "cancelled" | "expired";
  unresolvedSegmentId?: string;
  retainTranscript: boolean;
  config: AudioConfig;
}

export interface AudioWindow {
  startTimeMs: number;
  endTimeMs: number;
  overlapDurationMs: number;
  wav: ArrayBuffer | null;
}

export interface AdminKhutbahSession {
  sessionId: string;
  khutbaRefId: string | null;
  ipAddress: string | null;
  targetLanguage: string;
  startedAt: string;
  endedAt: string | null;
  status: Session["status"];
  recordedDurationMs: number;
  transcriptStatus: "available" | "expired" | "not_archived";
  transcriptExpiresAt: string | null;
}

export interface AdminKhutbahFilters {
  ipAddress?: string;
  khutbaRefId?: string;
  sessionId?: string;
  status?: Session["status"];
  cursor?: string;
}
