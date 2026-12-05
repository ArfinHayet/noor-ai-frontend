"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { TARGET_LANGUAGES } from "@/lib/languages";
import { TRANSLATIONS } from "@/lib/translations";

/** @type {import("react").Context<{ lang: string, setLang: import("react").Dispatch<import("react").SetStateAction<string>>, t: (key: string) => string, font: string, userInitials: string, dir: "rtl" | "ltr", targetLanguages: typeof TARGET_LANGUAGES } | null>} */
const LocaleContext = createContext(null);

const FONTS = {
  bn: "Hind Siliguri, sans-serif",
  en: "DM Sans, sans-serif",
  ur: "'Noto Nastaliq Urdu', 'Hind Siliguri', serif",
  ar: "'Noto Naskh Arabic', 'Amiri', serif",
};

const USER_INITIALS = { bn: "আ", en: "A", ur: "ع", ar: "ع" };

/** Read a cookie value by name from document.cookie */
function getCookie(name) {
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(name + "="));
  return match ? match.split("=")[1] : null;
}

export function LocaleProvider({ children }) {
  const [lang, setLang] = useState(() => {
    if (typeof window === "undefined") return "bn";

    // 1. Respect an explicit user choice stored in localStorage
    const stored = localStorage.getItem("lang");
    if (TRANSLATIONS[stored]) return stored;

    // 2. Fall back to the geo-detected language set by middleware
    const detected = getCookie("detected-lang");
    if (TRANSLATIONS[detected]) return detected;

    // 3. Ultimate hardcoded fallback
    return "bn";
  });

  const dir = TARGET_LANGUAGES.find(({ code }) => code === lang)?.direction ?? "ltr";

  useEffect(() => {
    localStorage.setItem("lang", lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const t = useCallback(
    (key) => (TRANSLATIONS[lang] ?? TRANSLATIONS.bn)[key] ?? TRANSLATIONS.en[key] ?? key,
    [lang],
  );
  const font = FONTS[lang] ?? FONTS.en;
  const userInitials = USER_INITIALS[lang] ?? USER_INITIALS.en;

  const value = useMemo(
    () => ({ lang, setLang, t, font, userInitials, dir, targetLanguages: TARGET_LANGUAGES }),
    [lang, setLang, t, font, userInitials, dir],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useLocale must be used within LocaleProvider");
  return ctx;
}
