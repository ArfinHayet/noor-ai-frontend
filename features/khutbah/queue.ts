import { ApiError, khutbahApi } from "./api";
import { trimWavPrefix } from "./audio";
import type { AudioConfig, AudioWindow, ChunkResult, Gap, SessionCredentials } from "./types";

type Entry =
  | { kind: "audio"; window: AudioWindow & { wav: ArrayBuffer }; sequence: number; enqueued: number }
  | { kind: "gap"; gap: Gap };

export function retryable(error: unknown): error is ApiError {
  return error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500 ||
    ["chunk_in_progress", "chunk_lease_lost"].includes(error.code));
}

export function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    function abort() { clearTimeout(timer); reject(signal.reason); }
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function waitOnline(signal: AbortSignal) {
  if (navigator.onLine) return;
  await new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const clean = () => {
      window.removeEventListener("online", online);
      signal.removeEventListener("abort", abort);
    };
    function online() { clean(); resolve(); }
    function abort() { clean(); reject(signal.reason); }
    window.addEventListener("online", online, { once: true });
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function runWithRetry<T>(
  run: (attempt: number) => Promise<T>, maxRetries: number, signal: AbortSignal, onWait?: (waiting: boolean) => void,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (!navigator.onLine) {
      onWait?.(true);
      await waitOnline(signal);
    }
    signal.throwIfAborted();
    onWait?.(false);
    try {
      return await run(attempt);
    } catch (error) {
      signal.throwIfAborted();
      if (!retryable(error) || error.code === "daily_quota" || attempt >= maxRetries) throw error;
      const backoff = 500 * 2 ** attempt + Math.random() * 350;
      onWait?.(error.status === 0);
      await delay(Math.max(backoff, error.retryAfterMs), signal);
    }
  }
}

export interface QueueState {
  pendingMs: number;
  pendingSince: number | null;
  processing: boolean;
  reconnecting: boolean;
  overflow: boolean;
}

export class ChunkQueue {
  private items: Entry[] = [];
  private bytes = 0;
  private bufferedMs = 0;
  private sequence = 1;
  private coveredUntil = 0;
  private previousWasAudio = false;
  private running: Promise<void> | null = null;
  private activity = new AbortController();
  private finishing = false;
  private halted = false;
  private reconnecting = false;

  constructor(
    private readonly config: AudioConfig, private readonly credentials: SessionCredentials, private readonly signal: AbortSignal,
    private readonly callbacks: {
      result: (result: ChunkResult) => void;
      state: (state: QueueState) => void;
      failed: (error: unknown, range: { start: number; end: number } | null) => void;
      sequenceLimit: () => void;
    },
  ) {
    signal.addEventListener("abort", () => this.activity.abort(signal.reason), { once: true });
  }

  addWindow(value: AudioWindow) {
    if (this.sequence > this.config.maxSequence) { this.callbacks.sequenceLimit(); return; }
    const wav = value.wav;
    if (!wav) { this.addGap(value.startTimeMs + value.overlapDurationMs, value.endTimeMs, "silence"); return; }
    const duration = value.endTimeMs - value.startTimeMs;
    const capBytes = this.config.maxQueueDurationMs * this.config.sampleRate / 500 + 44 * this.config.maxSequence;
    if (this.bufferedMs + duration > this.config.maxQueueDurationMs || this.bytes + wav.byteLength > capBytes) {
      this.addGap(value.startTimeMs + value.overlapDurationMs, value.endTimeMs, "queue_overflow");
      return;
    }
    this.items.push({ kind: "audio", window: { ...value, wav }, sequence: this.sequence++, enqueued: performance.now() });
    this.bytes += wav.byteLength;
    this.bufferedMs += duration;
    this.kick();
  }

  addGap(startTimeMs: number, endTimeMs: number, reason: Gap["reason"]) {
    if (endTimeMs <= startTimeMs) return;
    if (this.sequence > this.config.maxSequence) { this.callbacks.sequenceLimit(); return; }
    const sequence = this.sequence++;
    const tail = this.items.at(-1);
    if (tail?.kind === "gap" && tail.gap.reason === reason && tail.gap.endTimeMs === startTimeMs &&
        (this.items.length > 1 || !this.running)) {
      tail.gap = { ...tail.gap, lastSequence: sequence, endTimeMs };
    } else {
      this.items.push({ kind: "gap", gap: { firstSequence: sequence, lastSequence: sequence, startTimeMs, endTimeMs, reason } });
    }
    this.kick();
  }

  private publish() {
    const oldest = this.items.find(item => item.kind === "audio");
    this.callbacks.state({
      pendingMs: this.bufferedMs,
      pendingSince: oldest?.kind === "audio"
        ? oldest.enqueued - (oldest.window.endTimeMs - oldest.window.startTimeMs) : null,
      processing: !!this.running && !this.activity.signal.aborted,
      reconnecting: this.reconnecting,
      overflow: this.items.some(item => item.kind === "gap" && item.gap.reason === "queue_overflow"),
    });
  }

  private waiting = (value: boolean) => {
    this.reconnecting = value;
    this.publish();
  };

  private kick() {
    const signal = this.activity.signal;
    if (!this.running && !this.halted && this.items.length && !this.signal.aborted && !signal.aborted) {
      this.running = Promise.resolve().then(() => this.pump(signal)).finally(() => {
        this.running = null;
        this.waiting(false);
        this.kick();
      });
    }
    this.publish();
  }

  private async sendAudio(entry: Extract<Entry, { kind: "audio" }>, signal: AbortSignal) {
    const { window, sequence, enqueued } = entry;
    const start = this.previousWasAudio ? window.startTimeMs : Math.max(window.startTimeMs, this.coveredUntil);
    const overlap = Math.max(0, this.coveredUntil - start);
    const wav = trimWavPrefix(window.wav, start - window.startTimeMs, this.config.sampleRate);
    try {
      const response = await runWithRetry(attempt => {
        const body = new FormData();
        body.set("audio", new Blob([wav], { type: "audio/wav" }), "audio.wav");
        body.set("sequence", String(sequence));
        body.set("startTimeMs", String(start));
        body.set("endTimeMs", String(window.endTimeMs));
        body.set("overlapDurationMs", String(overlap));
        body.set("queueDelayMs", String(Math.min(2_700_000, Math.round(performance.now() - enqueued))));
        body.set("retryCount", String(attempt));
        return khutbahApi.upload(this.credentials, body, this.config.requestTimeoutMs + 5_000, signal);
      }, this.config.maxRetries, signal, this.waiting);
      return response;
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof ApiError) || ["daily_quota", "feature_unavailable", "session_not_found",
        "session_closed", "unexpected_sequence", "chunk_conflict", "provider_configuration"].includes(error.code)) throw error;
      return this.sendGap({
        firstSequence: sequence, lastSequence: sequence,
        startTimeMs: Math.max(this.coveredUntil, start), endTimeMs: window.endTimeMs, reason: "upload_failed",
      }, signal);
    }
  }

  private sendGap(gap: Gap, signal: AbortSignal) {
    return runWithRetry(() => khutbahApi.gap(this.credentials, gap, signal), this.config.maxRetries, signal, this.waiting);
  }

  private async pump(signal: AbortSignal) {
    while (this.items.length && !signal.aborted) {
      const entry = this.items[0];
      try {
        const result = entry.kind === "audio" ? await this.sendAudio(entry, signal) : await this.sendGap(entry.gap, signal);
        signal.throwIfAborted();
        this.coveredUntil = entry.kind === "audio" ? entry.window.endTimeMs : entry.gap.endTimeMs;
        this.previousWasAudio = entry.kind === "audio" && !result.gaps?.length;
        if (entry.kind === "audio") {
          this.bytes -= entry.window.wav.byteLength;
          this.bufferedMs -= entry.window.endTimeMs - entry.window.startTimeMs;
        }
        this.items.shift();
        this.callbacks.result(result);
        this.publish();
      } catch (error) {
        if (signal.aborted) return;
        this.halted = true;
        this.callbacks.failed(error, this.remaining());
        return;
      }
    }
  }

  pause() {
    this.activity.abort();
    this.waiting(false);
  }

  resume() {
    if (this.activity.signal.aborted && !this.signal.aborted) {
      this.activity = new AbortController();
      this.kick();
    }
  }

  remaining() {
    if (!this.items.length) return null;
    const tail = this.items.at(-1)!;
    return { start: this.coveredUntil, end: tail.kind === "audio" ? tail.window.endTimeMs : tail.gap.endTimeMs };
  }

  async drain() {
    if (this.finishing) return;
    this.finishing = true;
    while (this.running && !this.halted) await this.running;
  }

  clear() {
    this.halted = true;
    this.activity.abort();
    this.items = [];
    this.bytes = 0;
    this.bufferedMs = 0;
  }
}
