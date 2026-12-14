import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Zap } from "lucide-react";
import { useI18n } from "../i18n";
import { api } from "../lib/api";

/**
 * DEPLOY-3 — Free-tier Cold Start UX.
 *
 * `AuthProvider` already fires the cascade wake-up on mount. This banner observes
 * the same `/api/v1/health` endpoint and stays 100% silent for warm servers
 * (< 2.5s). If the server is still asleep after 2.5s it surfaces a gentle banner
 * under the Navbar with a fake 0 → 35s progress estimate and an instant `/academy`
 * escape hatch. A health response of `{ status: "ok" }` flips it to teal-green for
 * 1.8s, then smoothly auto-hides.
 */
const SHOW_AFTER_MS = 2500;
const READY_HOLD_MS = 1800;
const PROGRESS_WINDOW_MS = 35_000;
const RETRY_AFTER_MS = 4000;

type Phase = "hidden" | "waking" | "ready";

export function ColdStartBanner() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("hidden");
  const [elapsedMs, setElapsedMs] = useState(0);
  const shownAtRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let showTimer: number | undefined;
    let hideTimer: number | undefined;
    let retryTimer: number | undefined;

    const settleReady = () => {
      if (cancelled) return;
      window.clearTimeout(showTimer);
      window.clearTimeout(retryTimer);
      // Fast path: the server answered before the banner ever appeared — stay silent.
      setPhase((prev) => (prev === "waking" ? "ready" : "hidden"));
      hideTimer = window.setTimeout(() => {
        if (!cancelled) setPhase("hidden");
      }, READY_HOLD_MS);
    };

    const probe = () => {
      api
        .pingHealth()
        .then((health) => {
          if (cancelled) return;
          if (health?.status === "ok") {
            settleReady();
          } else {
            retryTimer = window.setTimeout(probe, RETRY_AFTER_MS);
          }
        })
        .catch(() => {
          if (cancelled) return;
          // Render/network hiccups during wake-up: keep the banner honest and retry.
          retryTimer = window.setTimeout(probe, RETRY_AFTER_MS);
        });
    };

    showTimer = window.setTimeout(() => {
      if (cancelled) return;
      shownAtRef.current = Date.now();
      setPhase("waking");
    }, SHOW_AFTER_MS);

    void probe();

    return () => {
      cancelled = true;
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
      window.clearTimeout(retryTimer);
    };
  }, []);

  useEffect(() => {
    if (phase !== "waking") return;
    const startedAt = shownAtRef.current || Date.now();
    const tick = () => {
      setElapsedMs(Math.min(PROGRESS_WINDOW_MS, Date.now() - startedAt));
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  const visible = phase !== "hidden";
  const ready = phase === "ready";
  const progressPct = ready ? 100 : Math.min(100, (elapsedMs / PROGRESS_WINDOW_MS) * 100);
  const elapsedSec = Math.min(35, Math.floor(elapsedMs / 1000));

  return (
    <div
      aria-live="polite"
      aria-hidden={!visible}
      className={`overflow-hidden transition-all duration-500 ease-out ${
        visible ? "max-h-40 opacity-100" : "pointer-events-none max-h-0 opacity-0"
      }`}
    >
      <div className="mx-auto w-full max-w-7xl px-4 pt-2 sm:px-6">
        <div
          className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-lg transition-colors duration-500 ${
            ready
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100 shadow-emerald-950/30"
              : "border-sky-500/35 bg-sky-500/10 text-sky-100 shadow-sky-950/30"
          }`}
        >
          {ready ? (
            <Check className="h-4 w-4 shrink-0 text-emerald-300" />
          ) : (
            <Zap className="h-4 w-4 shrink-0 animate-pulse text-sky-300" />
          )}
          <p className="min-w-0 flex-1 leading-relaxed">
            {ready ? (
              t("coldStart.ready")
            ) : (
              <>
                {t("coldStart.wakingBefore")}
                <Link
                  to="/academy"
                  tabIndex={visible ? 0 : -1}
                  className="mx-1 font-semibold text-sky-200 underline decoration-sky-400/60 underline-offset-2 transition hover:text-white"
                >
                  {t("coldStart.academyLink")}
                </Link>
                {t("coldStart.wakingAfter")}
              </>
            )}
          </p>
          {ready ? null : (
            <span className="shrink-0 tabular-nums text-[11px] font-semibold text-sky-200/80">
              {t("coldStart.elapsed", { sec: elapsedSec })}
            </span>
          )}
        </div>
        {ready ? null : (
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800/80">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-[width] duration-300 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
