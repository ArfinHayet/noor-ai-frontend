import { ApiError, getRefToken, khutbahApi, newCredentials } from "./api";
import { openCapture, type Capture } from "./capture";
import { ChunkQueue, runWithRetry, type QueueState } from "./queue";
import type { AudioConfig, ChunkResult, Gap, Session, SessionStatus, TargetLanguage } from "./types";

export const HISTORY_KEY = "noorai-khutbah-session";

type Callbacks = {
  status: (status: SessionStatus) => void;
  update: (result: ChunkResult) => void;
  queue: (value: QueueState) => void;
  elapsed: (elapsedMs: number) => void;
  level: (value: number) => void;
  finish: (session?: Session) => void;
  error: (error: unknown) => void;
  localGap: (range: { start: number; end: number }, reason: Gap["reason"]) => void;
};

export class LiveSession {
  private readonly credentials = newCredentials();
  private readonly aborter = new AbortController();
  private capture: Capture | undefined;
  private session: Session | undefined;
  private queue: ChunkQueue | undefined;
  private paused = false;
  private resuming = false;
  private stopping = false;
  private ended = false;
  private listeners = false;
  private creationRequested = false;
  private captureDeadline = 0;
  private captureLimit = 0;
  private elapsedBeforeCapture = 0;
  private listeningSince: number | undefined;
  private lastAudioEnd = 0;
  private interrupted = false;
  private pauseFlush: Promise<void> | undefined;
  private tick: ReturnType<typeof setInterval> | undefined;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  private drainTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly callbacks: Callbacks) {}

  async start(target: TargetLanguage, challenge: string, retain: boolean, archiveNotice: AudioConfig["adminArchiveNoticeVersion"]) {
    const signal = this.aborter.signal;
    try {
      this.callbacks.status("requesting_permission");
      this.capture = await openCapture(signal);
      this.callbacks.status("initializing");
      const refToken = getRefToken();
      const requestStart = performance.now();
      this.creationRequested = true;
      this.session = await runWithRetry(() => khutbahApi.create(this.credentials, refToken, target, challenge, retain, archiveNotice, signal), 1, signal);
      signal.throwIfAborted();
      if (this.session.status !== "active") throw new ApiError(410, "session_closed");
      if (this.session.retainTranscript) {
        try { sessionStorage.setItem(HISTORY_KEY, JSON.stringify(this.credentials)); } catch {}
      }
      const maxCapture = Date.parse(this.session.captureUntil) - Date.parse(this.session.startedAt);
      // Estimate server time at response without relying on the device wall clock.
      this.captureLimit = Math.min(this.session.config.maxSessionMinutes * 60_000, maxCapture);
      const receivedAt = performance.now();
      this.captureDeadline = receivedAt + this.captureLimit - Math.min(1000, (receivedAt - requestStart) / 2);
      this.queue = new ChunkQueue(this.session.config, this.credentials, signal, {
        result: this.callbacks.update,
        state: this.callbacks.queue,
        failed: (error, missing) => {
          if (missing) this.callbacks.localGap(missing, "upload_failed");
          this.fail(error);
        },
        sequenceLimit: () => {
          if (this.stopping) return;
          this.callbacks.error(new Error("sequence_limit"));
          void this.stop();
        },
      });
      this.stopTimer = setTimeout(() => {
        if (!this.paused) void this.stop();
      }, Math.max(0, this.captureDeadline - performance.now()));
      document.addEventListener("visibilitychange", this.visibility);
      window.addEventListener("pagehide", this.pageExit);
      this.listeners = true;
      if (document.hidden) void this.pause(true);
      else this.beginCapture(this.capture);
    } catch (error) {
      if (!signal.aborted) this.fail(error);
    }
  }

  private elapsed() {
    const listening = this.listeningSince === undefined ? 0 : performance.now() - this.listeningSince;
    return Math.min(this.captureLimit, Math.round(this.elapsedBeforeCapture + listening));
  }

  private freezeClock() {
    this.elapsedBeforeCapture = this.elapsed();
    this.listeningSince = undefined;
    clearInterval(this.tick);
    this.callbacks.elapsed(this.elapsedBeforeCapture);
  }

  private visibility = () => { if (document.hidden) void this.pause(true); };
  private pageExit = () => { this.cancel(); };

  private beginCapture(capture: Capture) {
    const captureBase = Math.max(this.lastAudioEnd, this.elapsed());
    const config = this.session?.config;
    if (!config || this.ended) { capture.close(); return; }
    if (this.interrupted) this.recordInterruption(captureBase);
    this.lastAudioEnd = captureBase;
    const remaining = Math.min(this.captureLimit - captureBase, this.captureDeadline - performance.now());
    capture.start(config, Math.max(0, Math.floor(remaining)), {
      window: window => {
        const startTimeMs = captureBase + window.startTimeMs;
        const endTimeMs = captureBase + window.endTimeMs;
        this.lastAudioEnd = endTimeMs;
        this.queue?.addWindow({ ...window, startTimeMs, endTimeMs });
      },
      level: value => { if (!this.paused && !this.stopping) this.callbacks.level(value); },
      interrupted: () => { void this.pause(true); },
    });
    this.paused = false;
    this.listeningSince = performance.now();
    this.tick = setInterval(() => this.callbacks.elapsed(this.elapsed()), 500);
    this.queue?.resume();
    this.callbacks.status("listening");
  }

  async pause(interrupted = false) {
    if (!this.session || this.paused || this.stopping || this.ended) return;
    this.paused = true;
    this.freezeClock();
    this.queue?.pause();
    this.interrupted = interrupted;
    this.callbacks.level(0);
    this.callbacks.status("paused");
    if (interrupted) this.callbacks.error(new Error("microphone_interrupted"));
    const capture = this.capture;
    this.capture = undefined;
    this.pauseFlush = capture?.flush().catch(() => capture.close());
    await this.pauseFlush;
  }

  async resume() {
    if (!this.paused || this.resuming || this.stopping || this.ended) return;
    if (performance.now() >= this.captureDeadline) { await this.stop(); return; }
    this.resuming = true;
    this.callbacks.status("requesting_permission");
    try {
      await this.pauseFlush;
      if (this.stopping || this.ended) return;
      this.capture = await openCapture(this.aborter.signal);
      if (this.stopping || this.ended) { this.capture.close(); return; }
      if (document.hidden || performance.now() >= this.captureDeadline) {
        this.capture.close();
        this.capture = undefined;
        if (performance.now() >= this.captureDeadline) { await this.stop(); return; }
        this.interrupted = true;
        this.callbacks.status("paused");
        return;
      }
      this.beginCapture(this.capture);
    } catch (error) {
      if (this.ended || this.stopping) return;
      this.capture?.close();
      this.capture = undefined;
      this.callbacks.error(error);
      this.callbacks.status("paused");
    } finally {
      this.resuming = false;
    }
  }

  async stop() {
    if (!this.session || this.stopping || this.ended) return;
    this.stopping = true;
    this.freezeClock();
    this.callbacks.status("stopping");
    this.callbacks.level(0);
    const deadline = this.captureDeadline + this.session.config.drainDurationMs;
    this.drainTimer = setTimeout(() => {
      this.callbacks.error(new Error("drain_timeout"));
      this.cancel();
    }, Math.max(0, Math.min(this.session.config.drainDurationMs, deadline - performance.now())));
    const capture = this.capture;
    this.capture = undefined;
    await this.pauseFlush;
    await capture?.flush().catch(() => capture.close());
    if (this.ended) return;
    if (this.interrupted) this.recordInterruption(this.elapsed());
    if (capture && this.elapsed() - this.lastAudioEnd > 750) {
      this.queue?.addGap(this.lastAudioEnd, this.elapsed(), "interrupted");
    }
    this.queue?.resume();
    await this.queue?.drain();
    if (this.ended) return;
    try {
      const result = await runWithRetry(() => khutbahApi.end(this.credentials, "drain", this.aborter.signal),
        this.session.config.maxRetries, this.aborter.signal);
      if (!this.ended) this.complete(result);
    } catch (error) {
      if (!this.ended) this.fail(error);
    }
  }

  private recordInterruption(end: number) {
    if (this.lastAudioEnd < end) this.queue?.addGap(this.lastAudioEnd, end, "interrupted");
    this.interrupted = false;
  }

  private fail(error: unknown) {
    if (this.ended) return;
    this.callbacks.error(error);
    this.cancel(false);
    this.callbacks.finish();
    this.callbacks.status("error");
  }

  cancel(notify = true) {
    if (this.ended) return;
    if (notify) {
      const missing = this.queue?.remaining();
      if (missing) this.callbacks.localGap(missing, "upload_failed");
    }
    this.dispose();
    // Also attempt this during creation, in case its response was lost.
    if (this.creationRequested) void khutbahApi.end(this.credentials, "cancel").catch(() => {});
    if (notify) {
      this.callbacks.finish();
      this.callbacks.status("completed");
    }
  }

  private complete(session: Session) {
    this.dispose();
    this.callbacks.finish(session);
    this.callbacks.status("completed");
  }

  private dispose() {
    this.ended = true;
    clearInterval(this.tick);
    clearTimeout(this.stopTimer);
    clearTimeout(this.drainTimer);
    if (this.listeners) {
      document.removeEventListener("visibilitychange", this.visibility);
      window.removeEventListener("pagehide", this.pageExit);
    }
    this.aborter.abort();
    this.capture?.close();
    this.queue?.clear();
    this.callbacks.level(0);
    this.callbacks.queue({ pendingMs: 0, pendingSince: null, processing: false, reconnecting: false, overflow: false });
  }
}
