import type { Locale } from "@tzp/shared-types";

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "tzp_locale";

export interface SupportedLanguageOption {
  code: Locale;
  shortLabel: string;
  nativeLabel: string;
  flag: string;
  badge?: string;
}

export interface ComingSoonLanguageOption {
  code: string;
  nativeLabel: string;
  flag: string;
}

export const SUPPORTED_LANGUAGES: SupportedLanguageOption[] = [
  { code: "en", shortLabel: "EN", nativeLabel: "English", flag: "🇺🇸", badge: "Default" },
  { code: "vi", shortLabel: "VI", nativeLabel: "Tiếng Việt", flag: "🇻🇳" },
];

export const COMING_SOON_LANGUAGES: ComingSoonLanguageOption[] = [
  { code: "ko", nativeLabel: "한국어", flag: "🇰🇷" },
  { code: "zh", nativeLabel: "中文", flag: "🇨🇳" },
  { code: "de", nativeLabel: "Deutsch", flag: "🇩🇪" },
  { code: "fr", nativeLabel: "Français", flag: "🇫🇷" },
];

/** Resolve initial locale: defaults to English ("en") unless user explicitly saved "vi". */
export function resolveInitialLocale(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "vi") return "vi";
    if (saved === "en") return "en";
  } catch {
    // Ignore storage access errors in restricted privacy modes
  }
  return DEFAULT_LOCALE;
}

export function persistLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage access errors
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale;
  }
}
