"use client";

import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type CSSProperties } from "react";
import { useLocale } from "@/context/LocaleContext";
import { useTheme } from "@/context/ThemeContext";
import { TurnstileWidget } from "@/components/security/TurnstileWidget";
import type { AppLanguage } from "@/lib/languages";
import { ApiError, khutbahApi } from "./api";
import { translationCopy } from "./copy";
import { HISTORY_KEY, LiveSession } from "./live-session";
import type { QueueState } from "./queue";
import { applyResult, closeUnresolved, formatTime, type TranscriptLine as Line } from "./transcript";
import type { AudioConfig, ChunkResult, Gap, Segment, Session, SessionCredentials, SessionStatus, TargetLanguage } from "./types";
import styles from "./translator.module.css";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const EMPTY_QUEUE: QueueState = { pendingMs: 0, pendingSince: null, processing: false, reconnecting: false, overflow: false };

type Notice = { code: string; retryAt?: number };

type IconButtonProps = Pick<ComponentPropsWithoutRef<"button">, "disabled" | "onClick"> & {
  icon: string;
  label: string;
  primary?: boolean;
};

function IconButton({ icon, label, primary, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      className={primary ? `${styles.actionButton} ${styles.primary}` : styles.actionButton}
      aria-label={label}
      {...props}
    >
      <i className={`pi pi-${icon} ${styles.actionIcon}`} aria-hidden="true" />
    </button>
  );
}

function RestartDialog({ copy, onDismiss, onConfirm }: {
  copy: ReturnType<typeof translationCopy>;
  onDismiss: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const isPresent = useIsPresent();
  const reduceMotion = useReducedMotion();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  const hidden = reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 };

  return (
    <dialog
      ref={dialog}
      className={styles.restartDialog}
      data-closing={!isPresent}
      role="alertdialog"
      aria-labelledby="khutbah-restart-title"
      aria-describedby="khutbah-restart-description"
      onCancel={event => {
        event.preventDefault();
        if (isPresent) onDismiss();
      }}
    >
      <motion.div
        className={styles.restartPanel}
        initial={reduceMotion ? false : hidden}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={hidden}
        transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
      >
        <h2 id="khutbah-restart-title">{copy.restart}</h2>
        <p id="khutbah-restart-description">{copy.restartConfirm}</p>
        <div className={`${styles.controls} ${styles.dialogActions}`}>
          <button type="button" onClick={() => { if (isPresent) onDismiss(); }}>{copy.dismiss}</button>
          <button type="button" className={styles.primary} onClick={() => { if (isPresent) onConfirm(); }}>{copy.restartAction}</button>
        </div>
      </motion.div>
    </dialog>
  );
}

const Subtitle = memo(function Subtitle({ segment, target, arabic, unclear }: {
  segment: Segment; target: AppLanguage; arabic: boolean; unclear: string;
}) {
  return (
    <article className={styles.line} data-status={segment.status}>
      <time className={styles.time}>{formatTime(segment.startTimeMs)}</time>
      {arabic && segment.arabic && <p className={styles.arabic} lang="ar" dir="rtl">{segment.arabic}</p>}
      <p className={styles.translation} lang={target.code} dir={target.direction}>{segment.translation}</p>
      {segment.status === "unclear" && <p className={styles.annotation}>{unclear}</p>}
    </article>
  );
});

function noticeFor(error: unknown): Notice {
  if (error instanceof ApiError) return {
    code: error.code, retryAt: error.retryAfterMs ? Date.now() + error.retryAfterMs : undefined,
  };
  if (error instanceof Error) {
    if (["NotAllowedError", "SecurityError"].includes(error.name)) return { code: "microphone_denied" };
    if (["NotReadableError", "NotFoundError", "OverconstrainedError"].includes(error.name)) return { code: "microphone_unavailable" };
    return { code: error.message };
  }
  return { code: "unavailable" };
}

export function KhutbahTranslator() {
  const { lang, dir, targetLanguages } = useLocale();
  const { theme } = useTheme();
  const copy = translationCopy(lang);
  const [selectedTarget, setSelectedTarget] = useState<TargetLanguage | null>(null);
  const [config, setConfig] = useState<AudioConfig | null>(null);
  const options = targetLanguages.filter(({ code }) => config?.targetLanguageCodes?.includes(code));
  const target = options.find(({ code }) => code === (selectedTarget ?? lang))
    ?? options.find(({ code }) => code === "en");
  const [status, setStatus] = useState<SessionStatus>("idle");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [challenge, setChallenge] = useState("");
  const [reset, setReset] = useState(0);
  const [showRestartDialog, setShowRestartDialog] = useState(false);
  const [restartRequested, setRestartRequested] = useState(false);
  const [retain, setRetain] = useState(false);
  const [showArabic, setShowArabic] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [queue, setQueue] = useState(EMPTY_QUEUE);
  const [lines, setLines] = useState<Map<string, Line>>(new Map());
  const [noSpeech, setNoSpeech] = useState(false);
  const [online, setOnline] = useState(true);
  const active = useRef<LiveSession | null>(null);
  const transcript = useRef<HTMLDivElement | null>(null);
  const stickToBottom = useRef(true);
  const starting = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localGap = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const updateConnection = () => setOnline(navigator.onLine);
    updateConnection();
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    const initialize = async () => {
      try {
        const available = await khutbahApi.config(controller.signal);
        if (controller.signal.aborted) return;
        if (available.transcriptPersistence) await restoreTranscript(controller.signal);
        if (!controller.signal.aborted) setConfig(available);
      } catch {
        if (!controller.signal.aborted) setNotice({ code: "unavailable" });
      }
    };
    async function restoreTranscript(signal: AbortSignal) {
      try {
        const saved = sessionStorage.getItem(HISTORY_KEY);
        if (!saved) return;
        const credentials = JSON.parse(saved) as SessionCredentials;
        const restored = new Map<string, Line>();
        let session: Session | undefined;
        let cursor: number | null = 0;
        while (cursor !== null && !signal.aborted) {
          const page = await khutbahApi.transcript(credentials, cursor, signal);
          for (const result of page.transcript) {
            const entries = applyResult(new Map(), result);
            for (const [id, line] of entries) restored.set(id, line);
          }
          cursor = page.afterSequence;
          session = page;
        }
        if (signal.aborted || !session) return;
        if (session.status === "active") session = await khutbahApi.end(credentials, "cancel", signal);
        if (signal.aborted) return;
        setSelectedTarget(session.targetLanguage);
        setLines(closeUnresolved(restored, session.unresolvedSegmentId));
        setStatus("completed");
      } catch (error) {
        if (!signal.aborted && (error instanceof SyntaxError || (error instanceof ApiError && error.status === 404))) {
          try { sessionStorage.removeItem(HISTORY_KEY); } catch {}
        }
      }
    }
    void initialize();
    return () => {
      controller.abort();
      starting.current = false;
      const current = active.current;
      active.current = null;
      current?.cancel(false);
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  useEffect(() => {
    const panel = transcript.current;
    if (panel && autoScroll && stickToBottom.current) panel.scrollTop = panel.scrollHeight;
  }, [lines, autoScroll, showArabic]);

  const canStart = status === "idle" || status === "completed" || status === "error";
  const canRestart = status === "listening" || status === "paused";
  const busy = !canStart;
  const begin = useCallback(() => {
    if (starting.current || active.current || !config || !target || !challenge || !online) return;
    starting.current = true;
    setRestartRequested(false);
    setSelectedTarget(target.code);
    setLines(new Map());
    setNoSpeech(false);
    setElapsed(0);
    setNotice(null);
    setCopied(false);
    setQueue(EMPTY_QUEUE);
    stickToBottom.current = true;
    try { sessionStorage.removeItem(HISTORY_KEY); } catch {}
    const stillCurrent = () => active.current === session;
    const session = new LiveSession({
      status: value => { if (stillCurrent()) setStatus(value); },
      update: result => {
        if (!stillCurrent()) return;
        setLines(current => applyResult(current, result));
        if (result.segments.length) setNoSpeech(false);
        else if ((result.gaps ?? []).every(gap => gap.reason === "silence")) setNoSpeech(true);
      },
      queue: value => { if (stillCurrent()) setQueue(value); },
      elapsed: value => { if (stillCurrent()) setElapsed(value); },
      level: value => { if (stillCurrent()) setLevel(value); },
      finish: result => {
        if (!stillCurrent()) return;
        setLines(current => closeUnresolved(current, result?.unresolvedSegmentId));
        setShowRestartDialog(false);
        setChallenge("");
        setReset(current => current + 1);
        if (!result) setRestartRequested(false);
        starting.current = false;
        // The status callback runs synchronously after finish.
        queueMicrotask(() => { if (stillCurrent()) active.current = null; });
      },
      error: error => { if (stillCurrent()) setNotice(noticeFor(error)); },
      localGap: (range, reason) => {
        if (!stillCurrent() || range.end <= range.start) return;
        const id = --localGap.current;
        setLines(current => applyResult(current, {
          sessionId: "", sequence: id, segments: [],
          gaps: [{ firstSequence: id, lastSequence: id, startTimeMs: range.start, endTimeMs: range.end, reason }],
        }));
      },
    });
    active.current = session;
    void session.start(target.code, challenge, retain, config.adminArchiveNoticeVersion);
  }, [challenge, config, online, retain, target]);

  useEffect(() => {
    if (!restartRequested || status !== "completed" || !challenge) return;
    if (document.hidden || !online) {
      setRestartRequested(false);
      return;
    }
    begin();
  }, [begin, challenge, online, restartRequested, status]);

  function restartSession() {
    setShowRestartDialog(false);
    const session = active.current;
    if (!session || !canRestart || !online) return;
    setRestartRequested(true);
    void session.stop();
  }

  async function copyTranscript() {
    const text = Array.from(lines.values()).map(line => line.kind === "segment"
      ? [line.segment.translation, line.segment.status === "unclear" ? `[${copy.unclear}]` : ""].filter(Boolean).join(" ")
      : `[${formatTime(line.gap.startTimeMs)}–${formatTime(line.gap.endTimeMs)} ${copy[line.gap.reason as Exclude<Gap["reason"], "silence">]}]`)
      .filter(Boolean).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch { setNotice({ code: "copy_error" }); }
  }

  function clearTranscript() {
    if (!window.confirm(copy.clearConfirm)) return;
    setLines(new Map());
    try { sessionStorage.removeItem(HISTORY_KEY); } catch {}
  }

  const colors = {
    "--kh-panel": theme.bgSec, "--kh-text": theme.text, "--kh-muted": theme.textSec,
    "--kh-border": theme.borderMed, "--kh-accent": theme.accent, "--kh-accent-bg": theme.accentBg,
    "--kh-input": theme.inputBg, "--kh-shadow": theme.shadow,
  } as CSSProperties;
  const statusLabel = queue.reconnecting && status === "listening" ? copy.reconnecting : copy[status];
  const noticeText = notice && (notice.code in copy ? copy[notice.code as keyof typeof copy] : copy.unavailable);
  const retryAt = notice?.code === "daily_quota" && notice.retryAt
    ? new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(notice.retryAt)
    : null;

  return (
    <section className={styles.page} style={colors} dir={dir} aria-labelledby="khutbah-title">
      <header className={styles.hero}>
        <h1 id="khutbah-title">{copy.title}</h1>
        <p>{copy.subtitle}</p>
      </header>

      <div className={styles.dashboard}>
        <div className={styles.settings}>
          <label className={styles.language}>
            {copy.target}
            <select value={target?.code ?? ""} disabled={busy || !options.length} onChange={event => {
              const selection = options.find(({ code }) => code === event.target.value);
              if (selection) setSelectedTarget(selection.code);
            }}>
              {options.map(({ code, direction, label }) => (
                <option key={code} value={code} lang={code} dir={direction}>{label}</option>
              ))}
            </select>
          </label>
          <div className={styles.clock} aria-label={statusLabel}>
            <span className={styles.time} aria-live="off">{formatTime(elapsed)}</span>
            <span className={styles.status} role="status">
              <span className={styles.dot} data-active={status === "listening"} />{statusLabel}
            </span>
          </div>
        </div>

        {status === "listening" && (
          <progress className={styles.meter} max="1" value={level} aria-label={copy.microphoneLevel} />
        )}

        {canStart && (
          <>
            <p className={styles.secondary}>
              {copy.disclosure}
              {config?.adminArchiveNoticeVersion === 1 && (
                <> <Link className={styles.privacyLink} href="/privacy" target="_blank" rel="noopener noreferrer">{copy.archivePrivacyLink}</Link></>
              )}
            </p>
            {config?.transcriptPersistence && (
              <label className={styles.check}><input type="checkbox" checked={retain} onChange={event => setRetain(event.target.checked)} />{copy.retain}</label>
            )}
            {config && SITE_KEY && (
              <TurnstileWidget
                siteKey={SITE_KEY}
                action="khutbah_start"
                onVerify={setChallenge}
                resetKey={reset}
                size="flexible"
                statusText={copy.verify}
              />
            )}
            {!config && !notice && <p className={styles.secondary} role="status">{copy.loading}</p>}
            {config && !SITE_KEY && <p className={styles.secondary} role="alert">{copy.unavailable}</p>}
          </>
        )}

        <div className={styles.controls}>
          {canStart && (
            <IconButton
              icon={status === "idle" ? "microphone" : "replay"}
              label={status === "idle" ? copy.start : copy.restart}
              primary
              onClick={begin}
              disabled={!config || !target || !challenge || !online}
            />
          )}
          {status === "listening" && (
            <IconButton icon="pause" label={copy.pause} onClick={() => void active.current?.pause()} />
          )}
          {status === "paused" && (
            <IconButton icon="play" label={copy.resume} primary onClick={() => { setNotice(null); void active.current?.resume(); }} />
          )}
          {canRestart && (
            <>
              <IconButton icon="stop-circle" label={copy.stop} onClick={() => void active.current?.stop()} />
              <IconButton icon="replay" label={copy.restart} onClick={() => setShowRestartDialog(true)} disabled={!online} />
            </>
          )}
          {(status === "stopping" || status === "requesting_permission" || status === "initializing") &&
            <button type="button" onClick={() => active.current?.cancel()}>{copy.cancel}</button>}
        </div>

        {busy && (
          <div className={styles.readouts}>
            <span role="status">{!online || queue.reconnecting ? copy.offline : copy.connected}</span>
            {queue.processing && <span>{copy.processing}</span>}
            {queue.pendingMs > 0 && <span>{copy.pending} <bdi>{formatTime(queue.pendingMs)}</bdi></span>}
            {queue.pendingSince !== null && <span>{copy.delay} <bdi>{formatTime(performance.now() - queue.pendingSince)}</bdi></span>}
          </div>
        )}
        {queue.overflow && <p className={styles.notice} role="status">{copy.queue_overflow}</p>}
        {noticeText && <p className={styles.notice} role="alert">{noticeText} {retryAt && <bdi>{retryAt}</bdi>}</p>}
      </div>

      <div className={styles.transcript}>
        <div className={styles.transcriptBar}>
          <h2>{copy.transcript}</h2>
          <div className={styles.options}>
            <label className={styles.check}><input type="checkbox" checked={showArabic} onChange={event => setShowArabic(event.target.checked)} />{copy.arabic}</label>
            <label className={styles.check}><input type="checkbox" checked={autoScroll} onChange={event => {
              if (event.target.checked) stickToBottom.current = true;
              setAutoScroll(event.target.checked);
            }} />{copy.auto}</label>
          </div>
        </div>
        <div className={styles.controls}>
          <IconButton icon={copied ? "check" : "copy"} label={copied ? copy.copied : copy.copy} primary disabled={!lines.size} onClick={() => void copyTranscript()} />
          <IconButton icon="trash" label={copy.clear} disabled={!lines.size} onClick={clearTranscript} />
        </div>
        <div
          className={styles.lines} ref={transcript} tabIndex={0} aria-label={copy.transcript}
          onScroll={event => {
            const panel = event.currentTarget;
            stickToBottom.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 48;
          }}
        >
          {!lines.size && <p className={styles.empty} role="status">{noSpeech ? copy.noSpeech : copy.empty}</p>}
          {Array.from(lines, ([key, line]) => line.kind === "segment"
            ? target && <Subtitle key={key} segment={line.segment} target={target} arabic={showArabic} unclear={copy.unclear} />
            : <p key={key} className={styles.gap}>
                <bdi>{formatTime(line.gap.startTimeMs)}–{formatTime(line.gap.endTimeMs)}</bdi>
                {" "}{copy[line.gap.reason as Exclude<Gap["reason"], "silence">]}
              </p>
          )}
        </div>
      </div>

      <footer className={styles.secondary}>
        <p>{copy.disclaimer}</p>
        <p>{copy.guidance}</p>
      </footer>
      <AnimatePresence>
        {showRestartDialog && canRestart && (
          <RestartDialog copy={copy} onDismiss={() => setShowRestartDialog(false)} onConfirm={restartSession} />
        )}
      </AnimatePresence>
    </section>
  );
}
