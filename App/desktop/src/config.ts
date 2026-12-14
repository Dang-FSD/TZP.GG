/**
 * Centralized Production & Release endpoints for TZP.GG Desktop Companion.
 *
 * Update these 3 constants before building a custom-domain release (`npm run dist:win`),
 * or override at runtime via `TZP_WEB_URL`, `TZP_API_URL`, and `TZP_GITHUB_REPO`.
 */

export const TZP_PROD_WEB_URL = "https://tzp-sc2.vercel.app";
export const TZP_PROD_API_URL = "https://tzp-server.onrender.com";
export const TZP_GITHUB_REPO = "Dang-FSD/TZP.GG";

export const TZP_DEV_WEB_URL = "http://localhost:5173";
export const TZP_DEV_API_URL = "http://127.0.0.1:4000";

export interface DesktopUpdateAvailable {
  version: string;
  tagName: string;
  htmlUrl: string;
  downloadUrl: string;
  publishedAt?: string;
}

export interface RuntimeUrls {
  webUrl: string;
  apiUrl: string;
  githubRepo: string;
  hasExplicitWebEnv: boolean;
  hasExplicitApiEnv: boolean;
}

function stripTrailingSlashes(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

function normalizeLocalLoopback(raw: string): string {
  return stripTrailingSlashes(raw).replace("://localhost:", "://127.0.0.1:");
}

/**
 * Resolve Web UI & Backend API defaults based on whether Electron is running
 * from a packaged `.exe` (`isPackaged === true`) vs local dev (`isPackaged === false`).
 * Runtime env vars `TZP_WEB_URL` and `TZP_API_URL` always take precedence for debugging.
 */
export function resolveRuntimeUrls(
  isPackaged: boolean,
  env: NodeJS.ProcessEnv = process.env,
): RuntimeUrls {
  const rawWebEnv = (env.TZP_WEB_URL || "").trim();
  const rawApiEnv = (env.TZP_API_URL || "").trim();
  const rawRepoEnv = (env.TZP_GITHUB_REPO || "").trim();

  const webUrl = rawWebEnv
    ? stripTrailingSlashes(rawWebEnv)
    : isPackaged
      ? stripTrailingSlashes(TZP_PROD_WEB_URL)
      : TZP_DEV_WEB_URL;

  const apiUrl = rawApiEnv
    ? normalizeLocalLoopback(rawApiEnv)
    : isPackaged
      ? stripTrailingSlashes(TZP_PROD_API_URL)
      : TZP_DEV_API_URL;

  const githubRepo = rawRepoEnv || TZP_GITHUB_REPO;

  return {
    webUrl,
    apiUrl,
    githubRepo,
    hasExplicitWebEnv: Boolean(rawWebEnv),
    hasExplicitApiEnv: Boolean(rawApiEnv),
  };
}

function tryGetOrigin(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).origin.toLowerCase();
  } catch {
    return null;
  }
}

function isLocalhostOrigin(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(rawUrl.trim());
  }
}

/**
 * Guard `serverUrl` from ever pointing at the static Web SPA origin (e.g. Vercel or `:5173`)
 * or keeping a stale dev `localhost` entry when running a packaged Production `.exe`.
 */
export function sanitizeConfiguredApiUrl(params: {
  candidateUrl: string | undefined | null;
  defaultApiUrl: string;
  defaultWebUrl: string;
  isPackaged: boolean;
  hasExplicitApiEnv: boolean;
}): string {
  const raw = (params.candidateUrl || "").trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return params.defaultApiUrl;
  if (raw.includes(":5173")) return params.defaultApiUrl;

  const candidateOrigin = tryGetOrigin(raw);
  const webOrigin = tryGetOrigin(params.defaultWebUrl);
  const apiOrigin = tryGetOrigin(params.defaultApiUrl);

  // Never accept the static Web frontend origin (e.g. https://tzp-gg.vercel.app) as the API server.
  if (candidateOrigin && webOrigin && webOrigin !== apiOrigin && candidateOrigin === webOrigin) {
    return params.defaultApiUrl;
  }

  // Packaged release builds should not stay stuck on a leftover local-dev 127.0.0.1:4000 config
  // unless TZP_API_URL was explicitly set in the environment for local debugging.
  if (params.isPackaged && !params.hasExplicitApiEnv && isLocalhostOrigin(raw)) {
    return params.defaultApiUrl;
  }

  return normalizeLocalLoopback(raw);
}

function collectOriginsWithLoopbackAlias(rawUrl: string | undefined | null): Set<string> {
  const origins = new Set<string>();
  if (!rawUrl) return origins;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return origins;
    origins.add(parsed.origin.toLowerCase());
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost") {
      const alt = new URL(parsed.origin);
      alt.hostname = "127.0.0.1";
      origins.add(alt.origin.toLowerCase());
    } else if (host === "127.0.0.1") {
      const alt = new URL(parsed.origin);
      alt.hostname = "localhost";
      origins.add(alt.origin.toLowerCase());
    }
  } catch {
    // Ignore unparseable URLs
  }
  return origins;
}

function isBlizzardAuthHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "battle.net" ||
    host.endsWith(".battle.net") ||
    host === "blizzard.com" ||
    host.endsWith(".blizzard.com") ||
    host === "battlenet.com.cn" ||
    host.endsWith(".battlenet.com.cn")
  );
}

export interface InAppAuthUrlOptions {
  webUrl: string;
  apiUrls: string[];
  allowFileProtocol?: boolean;
}

/**
 * Decide whether `mainWindow` may navigate to `rawUrl` in-app (keeping the full
 * Battle.net OAuth2 round-trip inside Electron instead of bouncing out via `shell.openExternal`).
 */
export function isAllowedInAppAuthUrl(
  rawUrl: string,
  options: InAppAuthUrlOptions = {
    webUrl: TZP_PROD_WEB_URL,
    apiUrls: [TZP_PROD_API_URL],
    allowFileProtocol: false,
  },
): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "file:") {
      return Boolean(options.allowFileProtocol);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return false;
    }

    const origin = url.origin.toLowerCase();
    const webOrigins = collectOriginsWithLoopbackAlias(options.webUrl);
    if (webOrigins.has(origin)) {
      return true;
    }

    if (url.pathname.startsWith("/api/v1/auth/")) {
      for (const apiUrl of options.apiUrls) {
        if (collectOriginsWithLoopbackAlias(apiUrl).has(origin)) {
          return true;
        }
      }
    }

    if (url.protocol === "https:" && isBlizzardAuthHostname(url.hostname)) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^[vV]/, "").split("+")[0];
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  const prerelease = match[4] ? match[4].split(".").filter(Boolean) : [];
  return { major, minor, patch, prerelease };
}

/**
 * SemVer 2.0.0 comparator:
 * Returns `1` if `a > b`, `-1` if `a < b`, `0` if equal (or unparseable mismatch handled by caller).
 * Stable releases outrank prereleases of the same `major.minor.patch` (`0.4.1 > 0.4.1-beta.2`),
 * and numeric prerelease tokens compare numerically (`beta.10 > beta.2`).
 */
export function compareSemver(aRaw: string, bRaw: string): number {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) return 0;

  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;

  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i++) {
    const idA = a.prerelease[i];
    const idB = b.prerelease[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    if (idA === idB) continue;

    const numA = /^\d+$/.test(idA) ? Number(idA) : null;
    const numB = /^\d+$/.test(idB) ? Number(idB) : null;
    if (numA !== null && numB !== null) {
      return numA > numB ? 1 : -1;
    }
    if (numA !== null) return -1;
    if (numB !== null) return 1;
    return idA > idB ? 1 : -1;
  }
  return 0;
}

export interface GithubReleaseAssetPayload {
  name?: unknown;
  browser_download_url?: unknown;
}

export interface GithubReleasePayload {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  assets?: unknown;
}

function isSafeHttpsGithubUrl(raw: unknown): raw is string {
  return typeof raw === "string" && /^https:\/\/github\.com\//i.test(raw.trim());
}

/**
 * Select the highest non-draft release from GitHub Releases payload that is strictly
 * newer than `currentVersion`. Pure function for deterministic verification.
 */
export function selectNewerGithubRelease(
  releases: unknown,
  currentVersion: string,
  githubRepo = TZP_GITHUB_REPO,
): DesktopUpdateAvailable | null {
  if (!Array.isArray(releases)) return null;
  if (!parseSemver(currentVersion)) return null;

  let bestTag: string | null = null;
  let bestRelease: GithubReleasePayload | null = null;

  for (const item of releases) {
    if (!item || typeof item !== "object") continue;
    const rel = item as GithubReleasePayload;
    if (rel.draft === true) continue;
    if (typeof rel.tag_name !== "string" || !parseSemver(rel.tag_name)) continue;

    if (compareSemver(rel.tag_name, currentVersion) <= 0) continue;
    if (!bestTag || compareSemver(rel.tag_name, bestTag) > 0) {
      bestTag = rel.tag_name;
      bestRelease = rel;
    }
  }

  if (!bestTag || !bestRelease) return null;

  const cleanVersion = bestTag.trim().replace(/^[vV]/, "").split("+")[0];
  const fallbackHtmlUrl = `https://github.com/${githubRepo}/releases/tag/${encodeURIComponent(bestTag.trim())}`;
  const htmlUrl = isSafeHttpsGithubUrl(bestRelease.html_url)
    ? bestRelease.html_url.trim()
    : fallbackHtmlUrl;

  let downloadUrl = htmlUrl;
  if (Array.isArray(bestRelease.assets)) {
    const validExeAssets = (bestRelease.assets as GithubReleaseAssetPayload[]).filter(
      (a) =>
        a &&
        typeof a.name === "string" &&
        /\.exe$/i.test(a.name) &&
        isSafeHttpsGithubUrl(a.browser_download_url),
    ) as Array<{ name: string; browser_download_url: string }>;

    const preferredSetup =
      validExeAssets.find((a) => /^TZP\.GG-Setup-latest\.exe$/i.test(a.name)) ??
      validExeAssets.find((a) => /Setup/i.test(a.name)) ??
      validExeAssets[0];

    if (preferredSetup) {
      downloadUrl = preferredSetup.browser_download_url.trim();
    }
  }

  return {
    version: cleanVersion,
    tagName: bestTag.trim(),
    htmlUrl,
    downloadUrl,
    publishedAt:
      typeof bestRelease.published_at === "string" ? bestRelease.published_at : undefined,
  };
}

/**
 * Lightweight, non-throwing GitHub Releases check (4s timeout).
 * Safe when offline or rate-limited — returns `null` on any error.
 */
export async function fetchDesktopUpdateAvailable(params: {
  currentVersion: string;
  githubRepo?: string;
  timeoutMs?: number;
}): Promise<DesktopUpdateAvailable | null> {
  const repo = (params.githubRepo || TZP_GITHUB_REPO).trim();
  if (!repo || !repo.includes("/")) return null;
  const timeoutMs = params.timeoutMs ?? 4000;

  try {
    const resp = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=5`, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "TZP.GG-Desktop-Companion",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return null;
    const json: unknown = await resp.json();
    return selectNewerGithubRelease(json, params.currentVersion, repo);
  } catch {
    // Offline, DNS failure, or timeout — stay completely silent.
    return null;
  }
}
