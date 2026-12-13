import { useCallback, useEffect, useState } from "react";
import type { Locale, SmurfLevel, SmurfSignalDTO } from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { en, type I18nDictionary, type I18nKey } from "./en";
import { vi } from "./vi";
import type { AcademyDictionary, AcademyDictionaryKey } from "./academy.en";

export type { I18nDictionary, I18nKey, AcademyDictionary, AcademyDictionaryKey };
export { en, vi };

export const DICTIONARIES: Record<Locale, I18nDictionary> = { en, vi };

/**
 * Lazy dictionary split (audit §6.4): the ~450 deep Academy strings live in
 * `academy.{en,vi}.ts` and are loaded only when `/academy` (or a quick-lookup
 * drawer) mounts. The core `academy.bridge.*` CTA strings stay in `en.ts`/`vi.ts`
 * so Match Detail / Profile chips render with zero async work.
 */
const ACADEMY_LOADERS: Record<Locale, () => Promise<AcademyDictionary>> = {
  en: () => import("./academy.en").then((mod) => mod.academyEn),
  vi: () => import("./academy.vi").then((mod) => mod.academyVi),
};

const academyCache = new Map<Locale, AcademyDictionary>();
const academyInFlight = new Map<Locale, Promise<AcademyDictionary>>();

export function getAcademyDictionary(locale: Locale): AcademyDictionary | undefined {
  return academyCache.get(locale);
}

export function loadAcademyDictionary(locale: Locale): Promise<AcademyDictionary> {
  const cached = academyCache.get(locale);
  if (cached) return Promise.resolve(cached);
  const pending = academyInFlight.get(locale);
  if (pending) return pending;

  const request = (ACADEMY_LOADERS[locale] ?? ACADEMY_LOADERS.en)()
    .then((dict) => {
      academyCache.set(locale, dict);
      return dict;
    })
    .finally(() => {
      academyInFlight.delete(locale);
    });
  academyInFlight.set(locale, request);
  return request;
}

export async function translateAcademy(
  locale: Locale,
  key: AcademyDictionaryKey,
): Promise<string> {
  const dict = await loadAcademyDictionary(locale);
  if (dict[key]) return dict[key];
  const fallback = await loadAcademyDictionary("en");
  return fallback[key] ?? key;
}

/** Convenience hook for `/academy` and the Match Detail quick-lookup drawer. */
export function useAcademyI18n() {
  const { locale } = useAuth();
  const [dictionary, setDictionary] = useState<AcademyDictionary | null>(
    () => getAcademyDictionary(locale) ?? null,
  );

  useEffect(() => {
    let active = true;
    if (getAcademyDictionary(locale)) {
      setDictionary(getAcademyDictionary(locale) ?? null);
      return () => {
        active = false;
      };
    }
    loadAcademyDictionary(locale)
      .then((dict) => {
        if (active) setDictionary(dict);
      })
      .catch(() => {
        if (active) setDictionary(null);
      });
    return () => {
      active = false;
    };
  }, [locale]);

  const t = useCallback(
    (key: AcademyDictionaryKey) => dictionary?.[key] ?? translate(locale, key as I18nKey),
    [dictionary, locale],
  );

  return { locale, ready: dictionary !== null, dictionary, t };
}


export function translate(
  locale: Locale,
  key: I18nKey,
  vars?: Record<string, string | number>,
): string {
  const dict = DICTIONARIES[locale] ?? en;
  let text = dict[key] ?? en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
  }
  return text;
}

export function useI18n() {
  const { locale } = useAuth();
  const isVi = locale === "vi";
  const t = (key: I18nKey, vars?: Record<string, string | number>) =>
    translate(locale, key, vars);
  return { locale, isVi, t };
}

export function localizeSmurfLevel(level: SmurfLevel, locale: Locale): string {
  if (level === "HIGH") return translate(locale, "common.smurfLevelHigh");
  if (level === "MEDIUM") return translate(locale, "common.smurfLevelMedium");
  return translate(locale, "common.smurfLevelLow");
}

export function localizeSmurfSummary(
  level: SmurfLevel,
  rawSummary: string,
  locale: Locale,
): string {
  if (locale !== "vi") return rawSummary;
  if (rawSummary.toLowerCase().includes("rate-limited") || rawSummary.toLowerCase().includes("unreachable")) {
    return "SC2 Pulse API đang tạm giới hạn tốc độ hoặc mất kết nối — hiển thị dữ liệu dự phòng.";
  }
  if (level === "HIGH") {
    return "Phát hiện nhiều dấu hiệu Smurf hoặc hạ MMR rõ rệt — chuẩn bị tinh thần gặp đối thủ thao tác sắc bén hơn mức MMR hiện tại.";
  }
  if (level === "MEDIUM") {
    return "Có một số biến động bất thường trên Ladder; đối thủ có thể đang leo rank bằng tộc phụ hoặc tài khoản phụ.";
  }
  return "Hồ sơ Ladder ổn định, khớp với mức MMR hiện tại — không có dấu hiệu Smurf đáng kể.";
}

export function localizeSmurfSignal(
  sig: SmurfSignalDTO,
  locale: Locale,
): { label: string; detail: string } {
  if (locale !== "vi") return { label: sig.label, detail: sig.detail };
  switch (sig.code) {
    case "BARCODE_ID":
      return {
        label: "Tài khoản Barcode",
        detail: "Sử dụng tên kiểu mã vạch (||||||||) thường gặp ở tài khoản phụ hoặc Smurf.",
      };
    case "PEAK_MMR_DROP": {
      const m = sig.label.match(/-(\d+)/);
      const gap = m?.[1];
      return {
        label: gap ? `Tụt sâu từ Đỉnh MMR (-${gap} MMR)` : "Chênh lệch lớn so với Đỉnh MMR",
        detail: gap
          ? `MMR hiện tại thấp hơn ${gap} điểm so với mức đỉnh gần đây.`
          : sig.detail,
      };
    }
    case "HIGH_WINRATE": {
      const m = sig.label.match(/([\d.]+)%/);
      const wr = m?.[1];
      return {
        label: wr ? `Tỷ lệ thắng rất cao (${wr}%)` : "Tỷ lệ thắng bất thường",
        detail: wr
          ? `Duy trì tỷ lệ thắng ${wr}% liên tục cho thấy tốc độ leo MMR vượt bậc.`
          : sig.detail,
      };
    }
    case "MMR_VOLATILITY": {
      const m = sig.label.match(/(\d+)\s*MMR/);
      const swing = m?.[1];
      return {
        label: swing ? `Biến động MMR mạnh (${swing} MMR)` : "Biến động MMR lớn",
        detail: swing
          ? `Biên độ dao động lên tới ${swing} MMR trong chuỗi trận gần đây.`
          : sig.detail,
      };
    }
    case "FRESH_ACCOUNT_SURGE":
      return {
        label: "Tài khoản ít trận thắng dồn dập",
        detail: "Số trận ghi nhận còn ít nhưng tỷ lệ thắng rất cao.",
      };
    default:
      return { label: sig.label, detail: sig.detail };
  }
}

export function localizeAgentNote(rawNote: string | undefined, locale: Locale): string | undefined {
  if (!rawNote || locale !== "vi") return rawNote;
  const lower = rawNote.toLowerCase();
  if (lower.includes("ai practice")) {
    return "Đối thủ AI luyện tập — Đã nhận diện chế độ Custom / Đấu AI.";
  }
  if (lower.includes("not found on public sc2 ladder") || lower.includes("not found on sc2 pulse")) {
    return "Không tìm thấy đối thủ trên Ladder công khai (trận Custom hoặc tài khoản chưa đánh xếp hạng).";
  }
  if (lower.includes("timed out") || lower.includes("no public ladder data") || lower.includes("unranked")) {
    return "Không có dữ liệu Ladder / Unranked.";
  }
  if (lower.includes("throttled")) {
    return "Tra cứu Ladder công khai đang tạm bận — hiển thị tên & chủng tộc đối thủ.";
  }
  if (lower.includes("fetching public ladder")) {
    return "Đang tra cứu dữ liệu Ladder công khai...";
  }
  return rawNote;
}

export function localizeResult(result: string, locale: Locale): string {
  const norm = result.toLowerCase();
  if (norm === "win") return translate(locale, "common.win");
  if (norm === "loss") return translate(locale, "common.loss");
  if (norm === "tie") return translate(locale, "common.tie");
  return translate(locale, "common.unknown");
}

const BADGE_KEYS: Record<string, I18nKey> = {
  CLEAN_SUPPLY: "badge.cleanSupply",
  WORKER_ENGINE: "badge.workerEngine",
  ZERO_FLOAT: "badge.zeroFloat",
  TRADE_MASTER: "badge.tradeMaster",
  DRILL_PASSED: "badge.drillPassed",
};

export function localizeBadge(code: string, locale: Locale): string {
  const key = BADGE_KEYS[code];
  return key ? translate(locale, key) : code;
}

export function localizeBadgeDesc(code: string, locale: Locale): string {
  const descKeys: Record<string, I18nKey> = {
    CLEAN_SUPPLY: "badge.cleanSupplyDesc",
    WORKER_ENGINE: "badge.workerEngineDesc",
    ZERO_FLOAT: "badge.zeroFloatDesc",
    TRADE_MASTER: "badge.tradeMasterDesc",
    DRILL_PASSED: "badge.drillPassedDesc",
  };
  const key = descKeys[code];
  return key ? translate(locale, key) : "";
}

const DESKTOP_ERROR_KEYS: Record<string, I18nKey> = {
  SC2_NOT_FOUND: "desktopError.SC2_NOT_FOUND",
  DOWNLOAD_FAILED: "desktopError.DOWNLOAD_FAILED",
  HASH_MISMATCH: "desktopError.HASH_MISMATCH",
  FILE_NOT_FOUND: "desktopError.FILE_NOT_FOUND",
  ACCESS_DENIED: "desktopError.ACCESS_DENIED",
  NETWORK_ERROR: "desktopError.NETWORK_ERROR",
  PARSE_FAILED: "desktopError.PARSE_FAILED",
};

export function localizeDesktopError(code: string | undefined, locale: Locale): string {
  const key = code ? DESKTOP_ERROR_KEYS[code.toUpperCase()] : undefined;
  return translate(locale, key ?? "desktopError.UNKNOWN_ERROR");
}

const LOCATION_KEYS: Record<string, I18nKey> = {
  TOP_LEFT: "location.topLeft",
  TOP_CENTER: "location.topCenter",
  TOP_RIGHT: "location.topRight",
  MIDDLE_LEFT: "location.middleLeft",
  CENTER_LEFT: "location.middleLeft",
  LEFT_CENTER: "location.middleLeft",
  MIDDLE_RIGHT: "location.middleRight",
  CENTER_RIGHT: "location.middleRight",
  RIGHT_CENTER: "location.middleRight",
  BOTTOM_LEFT: "location.bottomLeft",
  BOTTOM_CENTER: "location.bottomCenter",
  BOTTOM_RIGHT: "location.bottomRight",
  CENTER: "location.center",
  MIDDLE: "location.center",
  CENTRE: "location.center",
  ARMY_VALUE_CLIFF: "location.armyCliff",
};

export function localizeLocationHint(code: string | undefined, locale: Locale): string {
  const key = code ? LOCATION_KEYS[code.toUpperCase()] : undefined;
  return key ? translate(locale, key) : translate(locale, "location.unknown");
}

const DEVICE_STATUS_KEYS: Record<string, I18nKey> = {
  ACTIVE: "devices.statusActive",
  INACTIVE: "devices.statusInactive",
  ONLINE: "devices.statusOnline",
  OFFLINE: "devices.statusOffline",
  IDLE: "devices.statusIdle",
  QUEUED: "devices.statusQueued",
  UPLOADING: "devices.statusUploading",
  COMPLETED: "devices.statusCompleted",
  FAILED: "devices.statusFailed",
  PENDING: "devices.statusPending",
};

export function localizeDeviceStatus(status: string, locale: Locale): string {
  const key = DEVICE_STATUS_KEYS[status.toUpperCase()];
  return key ? translate(locale, key) : status;
}

const ARCHETYPE_KEYS: Record<string, I18nKey> = {
  STANDARD: "profile.archetypeStandard",
  TIMING_ATTACK: "profile.archetypeTimingAttack",
  TIMING: "profile.archetypeTimingAttack",
  ALL_IN: "profile.archetypeAllIn",
  ALLIN: "profile.archetypeAllIn",
  CHEESE: "profile.archetypeCheese",
  MACRO: "profile.archetypeMacro",
};

export function localizeArchetype(archetype: string, locale: Locale): string {
  const key = ARCHETYPE_KEYS[archetype.toUpperCase().replace(/[\s-]+/g, "_")];
  return key ? translate(locale, key) : archetype;
}

export function localizeMatchStatus(status: string, locale: Locale): string {
  switch (status) {
    case "COMPLETED":
      return translate(locale, "home.statusCompleted");
    case "PARSED_READY":
      return translate(locale, "home.statusParsedReady");
    case "AI_ANALYZING":
      return translate(locale, "home.statusAiAnalyzing");
    case "PARSING":
      return translate(locale, "home.statusParsing");
    case "QUEUED":
    case "UPLOADING":
      return translate(locale, "home.statusQueued");
    case "FAILED":
      return translate(locale, "home.statusFailed");
    default:
      return status;
  }
}
