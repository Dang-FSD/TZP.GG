import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderSearch,
  Gamepad2,
  Github,
  HardDrive,
  Info,
  Loader2,
  LogIn,
  MonitorDown,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  UploadCloud,
} from "lucide-react";
import { SITE_LINKS } from "../config/siteLinks";
import { useI18n } from "../i18n";

/**
 * DEPLOY-5 — `/download` landing for the Windows Desktop Companion.
 *
 * The page is fully static except for one lightweight GitHub Releases lookup
 * (5 releases, sessionStorage-cached for 15 minutes). Every CTA always has an
 * instant fallback (`VITE_DESKTOP_DOWNLOAD_URL` → `releases/latest/download/...`),
 * so a GitHub outage or API rate-limit never blocks a new tester from downloading.
 */
const CACHE_KEY_PREFIX = "tzp:download:release:";
const CACHE_TTL_MS = 15 * 60 * 1000;
const API_TIMEOUT_MS = 8000;
const CHECKSUM_TIMEOUT_MS = 6000;
const FALLBACK_VERSION = "v0.1.0-beta.1";
const FALLBACK_SIZE = "~78 MB";

interface GitHubAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

interface GitHubRelease {
  tag_name: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  assets?: GitHubAsset[];
}

interface ReleaseSnapshot {
  tag: string;
  htmlUrl: string;
  installerUrl: string;
  installerName: string;
  installerSize: number;
  portableUrl: string | null;
  sha256: string | null;
  sha256Url: string | null;
}

function envValue(name: string): string | undefined {
  const raw = (import.meta.env[name] as string | undefined)?.trim();
  if (!raw || raw.includes("<") || raw.includes(">")) return undefined;
  return raw;
}

function defaultRepo(): string {
  try {
    return new URL(SITE_LINKS.github).pathname.replace(/^\/+|\/+$/g, "");
  } catch {
    return "Dang-FSD/TZP.GG";
  }
}

const REPO = envValue("VITE_GITHUB_REPO") ?? defaultRepo();
const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
const FALLBACK_DOWNLOAD_URL =
  envValue("VITE_DESKTOP_DOWNLOAD_URL") ??
  `https://github.com/${REPO}/releases/latest/download/TZP.GG-Setup-latest.exe`;

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return FALLBACK_SIZE;
  const mb = bytes / (1024 * 1024);
  return `~${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

function readCachedSnapshot(): ReleaseSnapshot | null {
  try {
    const raw = sessionStorage.getItem(`${CACHE_KEY_PREFIX}${REPO}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; snapshot?: ReleaseSnapshot };
    if (!parsed?.snapshot || typeof parsed.savedAt !== "number") return null;
    if (Date.now() - parsed.savedAt > CACHE_TTL_MS) {
      sessionStorage.removeItem(`${CACHE_KEY_PREFIX}${REPO}`);
      return null;
    }
    return parsed.snapshot;
  } catch (err) {
    console.warn("[TZP /download] Ignoring unreadable release cache:", err);
    return null;
  }
}

function writeCachedSnapshot(snapshot: ReleaseSnapshot): void {
  try {
    sessionStorage.setItem(
      `${CACHE_KEY_PREFIX}${REPO}`,
      JSON.stringify({ savedAt: Date.now(), snapshot }),
    );
  } catch {
    // sessionStorage may be unavailable in private modes — the page still works.
  }
}

async function fetchSha256(url: string, installerName: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(CHECKSUM_TIMEOUT_MS) });
    if (!res.ok) return null;
    const text = await res.text();
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const preferred = lines.find((line) =>
      line.toLowerCase().includes(installerName.toLowerCase()),
    );
    const setupLine = preferred ?? lines.find((line) => /setup.*\.exe/i.test(line));
    const target = setupLine ?? lines.find((line) => /^[a-f0-9]{64}\b/i.test(line));
    const match = target?.match(/^([a-f0-9]{64})\b/i);
    return match ? match[1].toLowerCase() : null;
  } catch (err) {
    console.warn("[TZP /download] SHA256SUMS.txt lookup failed:", err);
    return null;
  }
}

async function fetchReleaseSnapshot(): Promise<ReleaseSnapshot | null> {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=5`, {
    headers: { Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
  const releases = (await res.json()) as GitHubRelease[];
  const release = releases.find((item) => !item.draft) ?? null;
  if (!release) return null;

  const assets = release.assets ?? [];
  const installer =
    assets.find((asset) => /setup.*\.exe$/i.test(asset.name)) ??
    assets.find((asset) => /\.exe$/i.test(asset.name)) ??
    null;
  const portable = assets.find((asset) => /portable.*\.exe$/i.test(asset.name)) ?? null;
  const sums =
    assets.find((asset) => /^sha256sums(\.txt)?$/i.test(asset.name)) ?? null;

  const installerName = installer?.name ?? "TZP.GG-Setup-latest.exe";
  const sha256 = sums ? await fetchSha256(sums.browser_download_url, installerName) : null;

  return {
    tag: release.tag_name,
    htmlUrl: release.html_url,
    installerUrl: installer?.browser_download_url ?? FALLBACK_DOWNLOAD_URL,
    installerName,
    installerSize: installer?.size ?? 0,
    portableUrl: portable?.browser_download_url ?? null,
    sha256,
    sha256Url: sums?.browser_download_url ?? null,
  };
}

async function copyToClipboard(text: string): Promise<boolean> {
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

export function DownloadPage() {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<ReleaseSnapshot | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "fallback">("loading");
  const [copied, setCopied] = useState<"sha" | "cmd" | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    const cached = readCachedSnapshot();
    if (cached) {
      setSnapshot(cached);
      setStatus("ready");
      return;
    }

    void (async () => {
      try {
        const next = await fetchReleaseSnapshot();
        if (!next) throw new Error("No published release found");
        writeCachedSnapshot(next);
        if (cancelled) return;
        setSnapshot(next);
        setStatus("ready");
      } catch (err) {
        if (cancelled) return;
        console.warn(
          "[TZP /download] GitHub Releases unavailable; using direct download fallback:",
          err,
        );
        setStatus("fallback");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const handleCopy = (value: string, kind: "sha" | "cmd") => {
    void copyToClipboard(value).then((ok) => {
      if (!ok) return;
      setCopied(kind);
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(null), 2400);
    });
  };

  const versionLabel = snapshot?.tag || FALLBACK_VERSION;
  const sizeLabel = snapshot?.installerSize ? formatSize(snapshot.installerSize) : FALLBACK_SIZE;
  const installerHref = snapshot?.installerUrl || FALLBACK_DOWNLOAD_URL;
  const portableHref = snapshot?.portableUrl || RELEASES_PAGE;
  const releaseHref = snapshot?.htmlUrl || RELEASES_PAGE;
  const certutilCommand = `certutil -hashfile ${snapshot?.installerName || "TZP.GG-Setup-latest.exe"} SHA256`;

  const steps = [
    {
      icon: LogIn,
      title: t("download.step1Title"),
      description: t("download.step1Desc"),
      tone: "border-sky-500/25 text-sky-300",
    },
    {
      icon: FolderSearch,
      title: t("download.step2Title"),
      description: t("download.step2Desc"),
      tone: "border-emerald-500/25 text-emerald-300",
    },
    {
      icon: Gamepad2,
      title: t("download.step3Title"),
      description: t("download.step3Desc"),
      tone: "border-amber-500/25 text-amber-300",
    },
  ];

  return (
    <div className="space-y-8">
      {/* 1. Hero download card */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-[#121c33] via-[#0e1526] to-[#090d16] p-6 sm:p-9">
        <div className="pointer-events-none absolute -right-24 -top-28 h-64 w-64 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl" />

        <div className="relative grid gap-8 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-[11px] font-bold text-sky-300">
              <MonitorDown className="h-3.5 w-3.5" />
              {t("download.badge")}
            </div>
            <h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">
              {t("download.title")}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              {t("download.subtitle")}
            </p>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-300">
              <span className="rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1">
                {t("download.version", { version: versionLabel })}
              </span>
              <span className="rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1">
                {sizeLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1">
                <MonitorDown className="h-3.5 w-3.5 text-sky-400" />
                {t("download.windows")}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <a
                href={installerHref}
                className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-cyan-400 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-sky-500/20 transition hover:brightness-110"
              >
                <Download className="h-4 w-4" />
                {t("download.installerCta")}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </a>
              <a
                href={portableHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/80 px-4 py-3 text-xs font-bold text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                <HardDrive className="h-4 w-4 text-emerald-400" />
                {t("download.portableCta")}
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-400">
              {snapshot?.sha256 ? (
                <button
                  type="button"
                  onClick={() => handleCopy(snapshot.sha256 ?? "", "sha")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2.5 py-1.5 font-semibold text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-200"
                >
                  {copied === "sha" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  {copied === "sha" ? t("download.shaCopied") : t("download.shaCopy")}
                </button>
              ) : snapshot?.sha256Url ? (
                <a
                  href={snapshot.sha256Url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2.5 py-1.5 font-semibold text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-200"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  {t("download.shaView")}
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
              <a
                href={releaseHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-slate-300 transition hover:text-white"
              >
                <Github className="h-3.5 w-3.5 text-slate-400" />
                {t("download.releaseLink")}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            {status === "fallback" ? (
              <p className="inline-flex items-start gap-1.5 text-[11px] font-medium text-amber-300/90">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {t("download.fallbackNote")}
              </p>
            ) : status === "loading" ? (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                {t("download.loading")}
              </p>
            ) : null}
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-700/70 bg-[#0b1220]/90 p-5 shadow-2xl shadow-black/40">
              <div className="flex items-center gap-1.5 border-b border-slate-800 pb-3">
                <span className="h-2 w-2 rounded-full bg-rose-400/80" />
                <span className="h-2 w-2 rounded-full bg-amber-400/80" />
                <span className="h-2 w-2 rounded-full bg-emerald-400/80" />
                <span className="ml-2 text-[10px] font-semibold tracking-wide text-slate-400">
                  TZP.GG Companion
                </span>
              </div>
              <div className="mt-4 flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-indigo-500 to-purple-600 text-sm font-black tracking-tighter text-white shadow-lg shadow-sky-500/20">
                  TZP
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-white">
                    {t("download.mockTitle")}
                  </div>
                  <div className="truncate text-[11px] text-slate-400">
                    {t("download.mockSubtitle")}
                  </div>
                </div>
              </div>
              <ul className="mt-4 space-y-2.5 text-[11px] leading-relaxed text-slate-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  {t("download.mockLine1")}
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  {t("download.mockLine2")}
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                  {t("download.mockLine3")}
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Three onboarding steps */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-extrabold text-white">{t("download.stepsTitle")}</h2>
          <p className="mt-1 text-sm text-slate-400">{t("download.stepsSubtitle")}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {steps.map((step, index) => (
            <div
              key={step.title}
              className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#111827] p-5"
            >
              <span className="font-mono-tabular absolute right-4 top-3 text-2xl font-black text-slate-800">
                0{index + 1}
              </span>
              <div
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border bg-slate-900/80 ${step.tone}`}
              >
                <step.icon className="h-4 w-4" />
              </div>
              <h3 className="mt-3 text-sm font-bold text-white">{step.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{step.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 3. SmartScreen transparency + Fair-Play promise */}
      <section className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-sky-500/25 bg-sky-950/20 p-6">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-sky-300" />
            <h2 className="text-base font-extrabold text-white">{t("download.smartTitle")}</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">{t("download.smartIntro")}</p>

          <div className="mt-4 rounded-xl border border-slate-700/80 bg-[#0b1220] p-4">
            <div className="flex items-center gap-2 text-[11px] font-bold text-slate-300">
              <MonitorDown className="h-4 w-4 text-sky-400" />
              {t("download.smartPanelTitle")}
            </div>
            <ol className="mt-3 space-y-2.5">
              <li className="flex items-start gap-2.5 text-xs text-slate-300">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-[10px] font-black text-sky-300 ring-1 ring-sky-500/30">
                  1
                </span>
                {t("download.smartStep1")}
              </li>
              <li className="flex items-start gap-2.5 text-xs text-slate-300">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-[10px] font-black text-sky-300 ring-1 ring-sky-500/30">
                  2
                </span>
                {t("download.smartStep2")}
              </li>
            </ol>
          </div>

          <div className="mt-4">
            <h3 className="text-xs font-bold text-slate-200">{t("download.smartWhyTitle")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">{t("download.smartWhy")}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/15 p-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-300" />
            <h2 className="text-base font-extrabold text-white">
              {t("download.smartWardenTitle")}
            </h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            {t("download.smartWarden")}
          </p>

          <div className="mt-4 rounded-xl border border-slate-700/80 bg-[#0b1220] p-4">
            <div className="flex items-center gap-2 text-[11px] font-bold text-slate-200">
              <Terminal className="h-4 w-4 text-emerald-300" />
              {t("download.smartCertTitle")}
            </div>
            <code className="mt-2 block overflow-x-auto rounded-lg bg-black/40 px-3 py-2 font-mono text-[11px] text-emerald-200">
              {certutilCommand}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(certutilCommand, "cmd")}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-200"
            >
              {copied === "cmd" ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-emerald-400" />
              )}
              {copied === "cmd" ? t("common.copied") : t("common.copy")}
            </button>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
              {t("download.smartCertHint")}
            </p>
          </div>

          <a
            href={releaseHref}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300 transition hover:text-emerald-200"
          >
            <Github className="h-3.5 w-3.5" />
            {t("download.sourceCode")}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </section>

      {/* 4. Fallback channels */}
      <section className="rounded-2xl border border-amber-500/20 bg-amber-950/10 p-6">
        <h2 className="text-base font-extrabold text-white">{t("download.fallbackTitle")}</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          {t("download.fallbackSubtitle")}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Link
            to="/upload"
            className="group flex items-start gap-3 rounded-xl border border-slate-700/80 bg-slate-900/60 p-4 transition hover:border-sky-500/40 hover:bg-slate-900"
          >
            <UploadCloud className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-white">{t("download.uploadTitle")}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {t("download.uploadDesc")}
              </p>
            </div>
            <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
          </Link>

          <Link
            to="/demo"
            className="group flex items-start gap-3 rounded-xl border border-slate-700/80 bg-slate-900/60 p-4 transition hover:border-emerald-500/40 hover:bg-slate-900"
          >
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-white">{t("download.demoTitle")}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {t("download.demoDesc")}
              </p>
            </div>
            <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-emerald-300" />
          </Link>
        </div>
      </section>
    </div>
  );
}
