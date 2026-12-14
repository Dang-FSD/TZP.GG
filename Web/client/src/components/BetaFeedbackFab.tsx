import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Check, MessageSquareWarning } from "lucide-react";
import { useAuth } from "../app/AuthContext";
import { SITE_LINKS } from "../config/siteLinks";
import { useI18n } from "../i18n";
import { getDesktopBridge } from "../lib/desktopBridge";

/**
 * DEPLOY-3 — Closed Beta feedback FAB.
 *
 * One click copies a diagnostic line (`[TZP Beta | route=... | locale=... | desktop=...]`)
 * so testers never need to open DevTools, then opens the configured feedback form.
 * When no form URL is configured it falls back to GitHub Issues with a prefilled body.
 *
 * The Desktop Loading Popup (`/live?mode=popup`) must stay completely clean, so the
 * FAB opts out there even though `AppShell` already short-circuits that route.
 */
const GITHUB_NEW_ISSUE = `${SITE_LINKS.github}/issues/new`;

function resolveFeedbackUrl(): string {
  const configured = (import.meta.env.VITE_BETA_FEEDBACK_URL as string | undefined)?.trim();
  if (!configured || configured.includes("<") || configured.includes(">")) {
    return GITHUB_NEW_ISSUE;
  }
  return configured;
}

function isDesktopApp(): boolean {
  try {
    return Boolean(getDesktopBridge());
  } catch {
    return false;
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export function BetaFeedbackFab() {
  const { locale } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  const [copied, setCopied] = useState(false);
  const toastTimerRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const isPopupMode =
    location.pathname === "/live" &&
    new URLSearchParams(location.search).get("mode") === "popup";
  if (isPopupMode) return null;

  const handleClick = () => {
    const route = `${location.pathname}${location.search}`;
    const diagnostics = `[TZP Beta | route=${route} | locale=${locale} | desktop=${isDesktopApp()}]`;

    const copiedPromise = copyText(diagnostics);

    const target = new URL(resolveFeedbackUrl());
    if (!target.searchParams.has("diagnostics")) {
      target.searchParams.set("diagnostics", diagnostics);
    }
    if (target.hostname === "github.com" && !target.searchParams.has("body")) {
      target.searchParams.set("title", "[Beta] Bug report / feedback");
      target.searchParams.set(
        "body",
        `**Diagnostics**\n\`\`\`\n${diagnostics}\n\`\`\`\n\n**What happened?**\n\n**Steps to reproduce**\n1. \n\n**Expected vs. actual**\n`,
      );
    }
    window.open(target.toString(), "_blank", "noopener,noreferrer");

    void copiedPromise.then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setCopied(false), 2800);
    });
  };

  return (
    <div className="fixed bottom-5 right-4 z-30 flex flex-col items-end gap-2 sm:right-6">
      {copied ? (
        <div
          role="status"
          className="max-w-[15rem] rounded-lg border border-emerald-500/40 bg-emerald-950/90 px-3 py-2 text-[11px] font-medium leading-snug text-emerald-100 shadow-xl backdrop-blur"
        >
          {t("feedback.copied")}
        </div>
      ) : null}
      <button
        type="button"
        onClick={handleClick}
        aria-label={t("feedback.ariaLabel")}
        className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-3.5 py-2 text-[11px] font-bold text-sky-100 shadow-xl shadow-sky-950/40 backdrop-blur transition hover:border-sky-300/60 hover:bg-sky-500/25 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
        ) : (
          <MessageSquareWarning className="h-3.5 w-3.5 shrink-0 text-sky-300" />
        )}
        <span className="whitespace-nowrap">{t("feedback.fab")}</span>
      </button>
    </div>
  );
}
