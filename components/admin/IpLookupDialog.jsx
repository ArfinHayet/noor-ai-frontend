"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTheme } from "@/context/ThemeContext";
import styles from "./IpLookupDialog.module.css";

export function IpLookupButton({ ip, onClick }) {
  if (!ip) return null;

  return (
    <button type="button" className={styles.ipButton} aria-haspopup="dialog"
      title="Look up IP location and ISP" onClick={onClick}>
      <bdi dir="ltr">{ip}</bdi>
    </button>
  );
}

export function IpLookupDialog({ ip, onDismiss }) {
  const { theme } = useTheme();
  const titleId = useId();
  const dialog = useRef(null);
  const [result, setResult] = useState(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function lookup() {
      try {
        const response = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, { signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data || data.error) {
          throw new Error(data?.reason || data?.message || "Unable to look up this IP address.");
        }

        if (controller.signal.aborted) return;
        setResult({ fields: [
          ["Country", data.country_name || data.country || "-"],
          ["City", data.city || "-"],
          ["ISP", data.org || data.asn || data.network || "-"],
        ] });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ error: error.message || "Unable to look up this IP address." });
        }
      }
    }
    void lookup();
    return () => controller.abort();
  }, [ip]);

  const colors = {
    "--ip-panel": theme.bgSec, "--ip-surface": theme.bgTer, "--ip-border": theme.border,
    "--ip-text": theme.text, "--ip-muted": theme.textSec, "--ip-shadow": theme.shadow,
  };

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      style={colors}
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onDismiss(); }}
      onClick={event => { if (event.target === event.currentTarget) onDismiss(); }}
    >
      <header className={styles.header}>
        <div>
          <h2 id={titleId}>IP address lookup</h2>
          <p><bdi dir="ltr">{ip}</bdi></p>
        </div>
        <button type="button" className={styles.close} onClick={onDismiss}>Close</button>
      </header>
      <div className={styles.content}>
        {!result && <p role="status">Looking up IP details…</p>}
        {result?.error && <p role="alert">{result.error}</p>}
        {result?.fields && (
          <dl className={styles.fields}>
            {result.fields.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </dialog>
  );
}
