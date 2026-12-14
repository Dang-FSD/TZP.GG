import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Download,
  FolderOpen,
  Monitor,
  PauseCircle,
  Radar,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { useI18n, type I18nKey } from "../i18n";
import { getDesktopBridge, type DesktopStatusInfo } from "../lib/desktopBridge";

interface DesktopUpdateAvailable {
  version: string;
  tagName?: string;
  htmlUrl: string;
  downloadUrl: string;
}

type DesktopStatusWithUpdate = DesktopStatusInfo & {
  updateAvailable?: DesktopUpdateAvailable | null;
};

type Sc2Phase = DesktopStatusInfo["sc2State"];

const PHASES: Array<{ key: Sc2Phase; labelKey: I18nKey; descKey: I18nKey }> = [
  { key: "IDLE", labelKey: "desktop.phaseIdle", descKey: "desktop.descIdle" },
  { key: "LOADING", labelKey: "desktop.phaseLoading", descKey: "desktop.descLoading" },
  { key: "IN_GAME_PASSIVE", labelKey: "desktop.phaseInGame", descKey: "desktop.descInGame" },
  { key: "POST_GAME", labelKey: "desktop.phasePostGame", descKey: "desktop.descPostGame" },
];

/**
 * Compact 4-phase live status bar shown ONLY inside TZP.GG Desktop App (Electron).
 * Never alters the 1-row Navbar or standard web browser layout.
 */
export function DesktopStatusBar() {
  const bridge = getDesktopBridge();
  const { t } = useI18n();

  const [status, setStatus] = useState<DesktopStatusWithUpdate | null>(null);

  useEffect(() => {
    if (!bridge) return;
    let active = true;

    bridge
      .getStatus()
      .then((s) => {
        if (active) setStatus(s as DesktopStatusWithUpdate);
      })
      .catch(() => {});

    const unsub = bridge.onStatusChanged?.((next) => {
      if (active) setStatus(next as DesktopStatusWithUpdate);
    });

    return () => {
      active = false;
      unsub?.();
    };
  }, [bridge]);

  if (!bridge || !status) return null;

  const activePhase = PHASES.find((p) => p.key === status.sc2State) ?? PHASES[0];
  const totalReplays = (status.folderStats ?? []).reduce((sum, f) => sum + f.replayCount, 0);
  const updateInfo = status.updateAvailable ?? null;
  const rawUpdateUrl = updateInfo?.downloadUrl || updateInfo?.htmlUrl || "";
  const safeUpdateHref = /^https:\/\/github\.com\//i.test(rawUpdateUrl) ? rawUpdateUrl : null;

  return (
    <div className="border-b border-slate-800/90 bg-[#070b14]/95">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px] sm:px-6">
        {/* Left: 4-Phase State Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            to="/live"
            className="inline-flex items-center gap-1.5 font-bold text-slate-300 hover:text-white"
          >
            <Monitor className="h-3.5 w-3.5 text-sky-400" />
            <span>{t("desktop.label")}</span>
          </Link>

          <div className="ml-1 flex items-center gap-1">
            {PHASES.map((phase) => {
              const isCurrent = status.sc2State === phase.key;
              const activeClass =
                phase.key === "LOADING"
                  ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                  : phase.key === "IN_GAME_PASSIVE"
                    ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-200"
                    : phase.key === "POST_GAME"
                      ? "border-purple-500/60 bg-purple-500/20 text-purple-200"
                      : "border-sky-500/60 bg-sky-500/20 text-sky-200";
              return (
                <Link
                  key={phase.key}
                  to="/live"
                  title={t(phase.descKey)}
                  className={`font-mono-tabular inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold transition ${
                    isCurrent
                      ? activeClass
                      : "border-slate-800 bg-slate-900/60 text-slate-500 hover:text-slate-300"
                  }`}
                >
                  {isCurrent && phase.key === "LOADING" && <Radar className="h-3 w-3 animate-pulse" />}
                  {isCurrent && phase.key === "IN_GAME_PASSIVE" && <ShieldCheck className="h-3 w-3" />}
                  {isCurrent && phase.key === "POST_GAME" && <UploadCloud className="h-3 w-3" />}
                  {t(phase.labelKey)}
                </Link>
              );
            })}
          </div>

          <span className="hidden text-slate-400 lg:inline">
            · {t(activePhase.descKey)}
          </span>
        </div>

        {/* Right: Watched Replay Folder & Auto-Upload Quick Indicator */}
        <div className="flex items-center gap-3">
          {updateInfo && safeUpdateHref && (
            <a
              href={safeUpdateHref}
              target="_blank"
              rel="noopener noreferrer"
              title={t("desktop.updateChipTitle", { version: updateInfo.version })}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/60 bg-amber-500/15 px-2 py-0.5 font-bold text-amber-200 transition hover:bg-amber-500/25 hover:text-white"
            >
              <Download className="h-3 w-3 text-amber-300" />
              <span>{t("desktop.updateChip", { version: updateInfo.version })}</span>
            </a>
          )}
          {status.lastUploadError?.authError && (
            <Link
              to="/devices"
              title={status.lastUploadError.message}
              className="inline-flex items-center gap-1 rounded-md border border-rose-500/50 bg-rose-500/15 px-2 py-0.5 font-bold text-rose-200 transition hover:bg-rose-500/25"
            >
              <AlertTriangle className="h-3 w-3" />
              {t("desktop.uploadAuthExpired")}
            </Link>
          )}
          {status.autoUploadPaused && (
            <span className="inline-flex items-center gap-1 text-amber-300">
              <PauseCircle className="h-3 w-3" />
              {t("desktop.autoUploadPaused")}
            </span>
          )}
          <Link
            to="/devices"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-0.5 text-slate-300 transition hover:border-sky-500/40 hover:text-white"
          >
            <FolderOpen className="h-3 w-3 text-emerald-400" />
            <span>
              {status.replayFolders.length > 0
                ? t("desktop.foldersCount", {
                    folders: status.replayFolders.length,
                    files: totalReplays,
                  })
                : t("desktop.noReplayFolder")}
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
}
