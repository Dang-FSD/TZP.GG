import { useEffect, useState } from "react";

export type AcademyDict = Record<string, string>;
export type AcademyTranslator = (key: string) => string;

/**
 * Lazy-loads the deep Academy dictionary for the active locale.
 * EN is also loaded as fallback when VI is active so a missing VI
 * string degrades to English instead of leaking a raw key.
 */
export function useAcademyDict(locale: string): { t: AcademyTranslator; ready: boolean } {
  const [dict, setDict] = useState<AcademyDict>({});
  const [fallback, setFallback] = useState<AcademyDict>({});

  useEffect(() => {
    let alive = true;
    if (locale === "vi") {
      void import("../../i18n/academy.vi").then((m) => {
        if (alive) setDict(m.academyVi);
      });
      void import("../../i18n/academy.en").then((m) => {
        if (alive) setFallback(m.academyEn);
      });
    } else {
      void import("../../i18n/academy.en").then((m) => {
        if (!alive) return;
        setDict(m.academyEn);
        setFallback(m.academyEn);
      });
    }
    return () => {
      alive = false;
    };
  }, [locale]);

  const t: AcademyTranslator = (key) => dict[key] ?? fallback[key] ?? key;
  return { t, ready: Object.keys(dict).length > 0 };
}

/** Lowercases and strips Vietnamese diacritics for forgiving search. */
export function normalizeSearch(value: string): string {
  return value
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

export function focusRingClass(focusedId: string | null, id: string): string {
  return focusedId === id
    ? " scroll-mt-28 ring-2 ring-sky-400/80 bg-sky-950/40 transition"
    : " scroll-mt-28";
}
