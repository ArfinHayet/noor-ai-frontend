"use client";

import { useEffect, useRef, useState } from "react";
import { useAdminSession } from "@/components/admin/AdminShell";
import { useTheme } from "@/context/ThemeContext";
import { adminKhutbahApi } from "@/features/khutbah/api";
import { translationCopy } from "@/features/khutbah/copy";
import { formatTime, orderedTranscript } from "@/features/khutbah/transcript";
import { TARGET_LANGUAGES } from "@/lib/languages";
import { IpLookupButton, IpLookupDialog } from "./IpLookupDialog";
import styles from "./KhutbahHistoryPanel.module.css";

const EMPTY_FILTERS = { ipAddress: "", khutbaRefId: "", sessionId: "", status: "" };
const INITIAL_QUERY = { filters: {}, cursors: [null] };
const STATUS_LABELS = { active: "Active", completed: "Completed", cancelled: "Cancelled", expired: "Expired" };
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const english = translationCopy("en");

function requestError(error, fallback) {
  if (error.status === 401 || error.status === 403) return "You need admin access to view Khutba sessions.";
  if (error.status === 400) return "Enter a valid IP address, Khutba Ref ID, or session ID.";
  if (error.code === "transcript_unavailable") return "This transcript is no longer available.";
  return fallback;
}

function TranscriptDialog({ row, token, onDismiss }) {
  const dialog = useRef(null);
  const [revision, setRevision] = useState(0);
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const results = [];
        let page = await adminKhutbahApi.transcript(row.sessionId, 0, token, controller.signal);
        results.push(...page.transcript);
        while (page.afterSequence !== null) {
          page = await adminKhutbahApi.transcript(row.sessionId, page.afterSequence, token, controller.signal);
          results.push(...page.transcript);
        }
        if (!controller.signal.aborted) {
          setDetails({ session: page.session, lines: orderedTranscript(results, page.session.status !== "active") });
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setDetails(null);
          setError(requestError(cause, "Could not load the transcript."));
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision, row.sessionId, token]);

  const selected = details?.session ?? row;
  const language = TARGET_LANGUAGES.find(({ code }) => code === selected.targetLanguage);
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="khutbah-transcript-title" onCancel={onDismiss}>
      <header className={styles.dialogHeader}>
        <div>
          <h2 id="khutbah-transcript-title">Khutba transcript</h2>
          <p className={styles.identity}>{selected.sessionId}</p>
          <p className={styles.muted}>
            {STATUS_LABELS[selected.status]} · {formatTime(selected.recordedDurationMs)}
            {selected.status !== "active" && selected.transcriptExpiresAt && ` · Available until ${DATE.format(new Date(selected.transcriptExpiresAt))}`}
          </p>
        </div>
        <div className={styles.actions}>
          <button type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>Refresh</button>
          <button type="button" onClick={onDismiss}>Close</button>
        </div>
      </header>
      <div className={styles.transcript} aria-busy={loading}>
        {loading && <p role="status" className={styles.muted}>Loading transcript…</p>}
        {error && <p role="alert">{error}</p>}
        {details?.lines.length === 0 && <p className={styles.muted}>No transcript lines yet.</p>}
        {details?.lines.map(line => {
          if (line.kind === "gap") {
            const { gap } = line;
            return <p key={`gap-${gap.firstSequence}`} className={styles.gap}>
              {formatTime(gap.startTimeMs)}–{formatTime(gap.endTimeMs)} · {gap.reason === "silence" ? "Silence" : english[gap.reason]}
            </p>;
          }
          const { segment } = line;
          return (
            <article key={segment.id} className={styles.segment}>
              <span className={styles.muted}>{formatTime(segment.startTimeMs)}–{formatTime(segment.endTimeMs)}
                {segment.status === "unclear" && " · Unclear speech"}
                {segment.status === "provisional" && " · In progress"}
              </span>
              {segment.arabic && <p lang="ar" dir="rtl">{segment.arabic}</p>}
              <p lang={selected.targetLanguage} dir={language?.direction ?? "auto"}>{segment.translation}</p>
            </article>
          );
        })}
      </div>
    </dialog>
  );
}

export function KhutbahHistoryPanel() {
  const { session } = useAdminSession();
  const { theme } = useTheme();
  const token = session?.access_token;
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [query, setQuery] = useState(INITIAL_QUERY);
  const [list, setList] = useState(null);
  const [selected, setSelected] = useState(null);
  const [selectedIp, setSelectedIp] = useState(null);
  const loading = list?.query !== query || list?.token !== token;
  const { rows, nextCursor, error } = loading ? { rows: [], nextCursor: null, error: "" } : list;

  useEffect(() => {
    if (!token) return undefined;
    const controller = new AbortController();
    adminKhutbahApi.search({ ...query.filters, cursor: query.cursors.at(-1) ?? undefined }, token, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setList({ query, token, rows: result.items, nextCursor: result.nextCursor, error: "" });
      })
      .catch(cause => {
        if (controller.signal.aborted) return;
        setList({ query, token, rows: [], nextCursor: null, error: requestError(cause, "Could not load the Khutba sessions.") });
      });
    return () => controller.abort();
  }, [query, token]);

  function search(event) {
    event.preventDefault();
    const filters = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
    setQuery({ filters, cursors: [null] });
  }

  const colors = {
    "--kh-admin-background": theme.bgSec, "--kh-admin-text": theme.text, "--kh-admin-muted": theme.textSec,
    "--kh-admin-border": theme.borderMed, "--kh-admin-accent": theme.accent, "--kh-admin-accent-bg": theme.accentBg,
    "--ip-link": theme.accent,
  };
  return (
    <section className={styles.panel} style={colors}>
      <h1>Khutba</h1>
      <form className={styles.filters} onSubmit={search}>
        {[ ["ipAddress", "IP address"], ["khutbaRefId", "Khutba Ref ID"], ["sessionId", "Session ID"] ].map(([key, label]) => (
          <label key={key}>{label}
            <input value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
          </label>
        ))}
        <label>Status
          <select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value })}>
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <div className={styles.actions}>
          <button type="submit" className={styles.primary}>Search</button>
          <button type="button" onClick={() => { setDraft(EMPTY_FILTERS); setQuery({ ...INITIAL_QUERY }); }}>Clear</button>
          <button type="button" disabled={loading} onClick={() => setQuery(current => ({ ...current }))}>Refresh</button>
        </div>
      </form>
      {loading && <p role="status" className={styles.muted}>Loading sessions…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && !rows.length && <p className={styles.muted}>No sessions match these filters.</p>}
      {!!rows.length && <div className={styles.tableScroll} aria-busy={loading}>
        <table>
          <caption className={styles.visuallyHidden}>Khutba sessions from the last 30 days</caption>
          <thead><tr>
            <th scope="col">Started</th><th scope="col">Status</th><th scope="col">Recorded</th>
            <th scope="col">Language</th><th scope="col">Starting IP</th><th scope="col">Khutba Ref ID</th>
            <th scope="col">Session ID</th><th scope="col">Transcript</th>
          </tr></thead>
          <tbody>{rows.map(row => (
            <tr key={row.sessionId}>
              <td><time dateTime={row.startedAt}>{DATE.format(new Date(row.startedAt))}</time></td>
              <td>{STATUS_LABELS[row.status]}</td>
              <td>{formatTime(row.recordedDurationMs)}</td>
              <td>{TARGET_LANGUAGES.find(({ code }) => code === row.targetLanguage)?.label ?? row.targetLanguage}</td>
              <td className={styles.identity}>
                {row.ipAddress
                  ? <IpLookupButton ip={row.ipAddress} onClick={() => setSelectedIp(row.ipAddress)} />
                  : <span className={styles.muted}>Unavailable</span>}
              </td>
              <td className={styles.identity}>{row.khutbaRefId ?? "Unavailable"}</td>
              <td className={styles.identity}>{row.sessionId}</td>
              <td>{row.transcriptStatus === "available"
                ? <button type="button" onClick={() => setSelected(row)}>View transcript</button>
                : <span className={styles.muted}>{row.transcriptStatus === "expired" ? "Expired" : "Unavailable"}</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
      {(nextCursor || query.cursors.length > 1) && <nav className={styles.pagination} aria-label="Session pages">
        <button type="button" disabled={loading || query.cursors.length === 1}
          onClick={() => setQuery(current => ({ ...current, cursors: current.cursors.slice(0, -1) }))}>Previous</button>
        <span>Page {query.cursors.length}</span>
        <button type="button" disabled={loading || !nextCursor}
          onClick={() => setQuery(current => ({ ...current, cursors: [...current.cursors, nextCursor] }))}>Next</button>
      </nav>}
      {selected && token && <TranscriptDialog row={selected} token={token} onDismiss={() => setSelected(null)} />}
      {selectedIp && token && <IpLookupDialog ip={selectedIp} onDismiss={() => setSelectedIp(null)} />}
    </section>
  );
}
