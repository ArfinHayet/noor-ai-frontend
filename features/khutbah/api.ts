import { API_BASE_URL } from "@/lib/constants";
import type { AdminKhutbahFilters, AdminKhutbahSession, AudioConfig, ChunkResult, Gap, Session, SessionCredentials, TargetLanguage } from "./types";

const base = (process.env.NEXT_PUBLIC_KHUTBAH_API_BASE_URL || API_BASE_URL).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly retryAfterMs = 0) { super(code); }
}

export function retryAfter(value: string | null, now = Date.now()): number {
  if (!value) return 0;
  const seconds = Number(value);
  return Math.max(0, Number.isFinite(seconds) ? seconds * 1000 : (Date.parse(value) || now) - now);
}

async function request<T>(
  path: string, init: RequestInit, timeout: number, signal?: AbortSignal, credentials?: SessionCredentials,
): Promise<T> {
  const aborter = new AbortController();
  const abort = () => aborter.abort(signal?.reason);
  const timer = setTimeout(() => aborter.abort(new DOMException("Timeout", "TimeoutError")), timeout);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const headers = new Headers(init.headers);
  if (credentials) headers.set("Authorization", `Bearer ${credentials.token}`);
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");

  try {
    const response = await fetch(base + path, { ...init, headers, signal: aborter.signal, cache: "no-store" });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiError(response.status, payload?.error ?? "request_failed", retryAfter(response.headers.get("Retry-After")));
    }
    if (!payload?.success || !payload.data) throw new ApiError(502, "invalid_response");
    return payload.data;
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, aborter.signal.aborted ? "request_timeout" : "offline");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

const path = (credentials: SessionCredentials) => `/khutbah/sessions/${encodeURIComponent(credentials.sessionId)}`;
const REF_TOKEN_KEY = "noorai-khutbah-ref-token";

export const khutbahApi = {
  config: (signal: AbortSignal) => request<AudioConfig>("/khutbah/config", {}, 8_000, signal),
  create: (credentials: SessionCredentials, refToken: string, targetLanguage: TargetLanguage, captchaToken: string,
    retainTranscript: boolean, adminArchiveNoticeVersion: AudioConfig["adminArchiveNoticeVersion"], signal: AbortSignal) =>
    request<Session>("/khutbah/sessions", {
      method: "POST", body: JSON.stringify({ sessionId: credentials.sessionId, refToken, sourceLanguage: "ar", targetLanguage,
        captchaToken, retainTranscript, adminArchiveNoticeVersion: adminArchiveNoticeVersion ?? undefined }),
    }, 12_000, signal, credentials),
  upload: (credentials: SessionCredentials, form: FormData, timeout: number, signal: AbortSignal) =>
    request<ChunkResult>(path(credentials) + "/chunks", { method: "POST", body: form }, timeout, signal, credentials),
  gap: (credentials: SessionCredentials, gap: Gap, signal: AbortSignal) =>
    request<ChunkResult>(path(credentials) + "/gaps", { method: "POST", body: JSON.stringify(gap) }, 10_000, signal, credentials),
  end: (credentials: SessionCredentials, mode: "drain" | "cancel", signal?: AbortSignal) =>
    request<Session>(path(credentials) + "/end", {
      method: "POST", keepalive: mode === "cancel", body: JSON.stringify({ mode }),
    }, 8_000, signal, credentials),
  transcript: (credentials: SessionCredentials, cursor: number, signal: AbortSignal) =>
    request<Session & { transcript: ChunkResult[]; afterSequence: number | null }>(
      path(credentials) + `?afterSequence=${cursor}`, {}, 10_000, signal, credentials,
    ),
};

export const adminKhutbahApi = {
  search: (filters: AdminKhutbahFilters, accessToken: string, signal: AbortSignal) =>
    request<{ items: AdminKhutbahSession[]; nextCursor: string | null }>("/admin/khutbah/sessions/search", {
      method: "POST", body: JSON.stringify(filters), headers: { Authorization: `Bearer ${accessToken}` },
    }, 10_000, signal),
  transcript: (sessionId: string, afterSequence: number, accessToken: string, signal: AbortSignal) =>
    request<{ session: AdminKhutbahSession; transcript: ChunkResult[]; afterSequence: number | null }>(
      `/admin/khutbah/sessions/${encodeURIComponent(sessionId)}/transcript?afterSequence=${afterSequence}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }, 10_000, signal),
};

function randomToken() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newCredentials(): SessionCredentials {
  return { sessionId: crypto.randomUUID(), token: randomToken() };
}

export function getRefToken(): string {
  try {
    const existing = localStorage.getItem(REF_TOKEN_KEY);
    if (existing && /^[A-Za-z0-9_-]{43}$/.test(existing)) return existing;
    const token = randomToken();
    localStorage.setItem(REF_TOKEN_KEY, token);
    return token;
  } catch {
    throw new Error("quota_storage_unavailable");
  }
}
