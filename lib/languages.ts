export const TARGET_LANGUAGES = [
  { code: "bn", short: "বাং", label: "বাংলা", direction: "ltr" },
  { code: "en", short: "EN", label: "English", direction: "ltr" },
  { code: "ur", short: "اردو", label: "اردو", direction: "rtl" },
  { code: "ar", short: "عربي", label: "العربية", direction: "rtl" },
] as const;

export type AppLanguage = typeof TARGET_LANGUAGES[number];
