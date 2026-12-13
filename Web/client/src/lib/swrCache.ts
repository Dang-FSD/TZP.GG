/**
 * Lightweight Stale-While-Revalidate (SWR) Client Cache (in-memory + sessionStorage).
 * Enables instant 0ms tab switching across Profile, Upload, Academy, and Live Hub
 * while silently refreshing fresh data from the backend in the background.
 *
 * Every key is automatically scoped by the active `userId` + `locale` identity
 * (see `setSwrCacheIdentity`). This keeps account A's data from leaking into
 * account B and prevents a stale socket payload from overwriting another
 * language's entry (CLI-R05).
 *
 * Callers may still append the locale to their own key (legacy pages and socket
 * handlers). The identity already carries it, so a trailing `:vi` / `:en` is
 * stripped before scoping; otherwise a payload written as `profile:...` would
 * never match a read key of `profile:...:vi` and would land in a dead key.
 */

interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

export interface SwrCacheIdentity {
  userId?: string | null;
  locale?: string | null;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
// v2 = identity-scoped keys. v1 entries are never read and are purged by clearSwrCache().
const STORAGE_PREFIX = "tzp_swr_v2:";
const LEGACY_STORAGE_PREFIXES = ["tzp_swr_v1:"];
const DEFAULT_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes stale window

let cacheIdentity: { userId: string | null; locale: string | null } = {
  userId: null,
  locale: null,
};

function normalizeIdentitySegment(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  return normalized.length > 0 ? normalized : null;
}

/**
 * Bind the cache to the signed-in account + active UI locale.
 * Call it whenever auth or locale changes; `clearSwrCache()` handles the
 * cross-account purge, this only decides which namespace reads/writes use.
 */
export function setSwrCacheIdentity(identity: SwrCacheIdentity): void {
  cacheIdentity = {
    userId: normalizeIdentitySegment(identity.userId),
    locale: normalizeIdentitySegment(identity.locale),
  };
}

/** Compose the effective storage key: `<caller key>:u_<userId>:l_<locale>`. */
export function scopedSwrKey(key: string): string {
  const parts = [stripTrailingLocale(key)];
  if (cacheIdentity.userId) parts.push(`u_${cacheIdentity.userId}`);
  if (cacheIdentity.locale) parts.push(`l_${cacheIdentity.locale}`);
  return parts.join(":");
}

/**
 * Locale is already part of the identity scope. Removing a caller-supplied
 * trailing locale keeps reads and socket writes on the same canonical key.
 */
function stripTrailingLocale(key: string): string {
  return key.replace(/:(vi|en)$/i, "");
}

function isCacheStorageKey(key: string): boolean {
  return (
    key.startsWith(STORAGE_PREFIX) ||
    LEGACY_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))
  );
}

export function getSwrCache<T>(key: string, maxAgeMs = DEFAULT_MAX_AGE_MS): T | null {
  const now = Date.now();
  const scopedKey = scopedSwrKey(key);
  const mem = memoryCache.get(scopedKey) as CacheEntry<T> | undefined;
  if (mem && now - mem.updatedAt <= maxAgeMs) {
    return mem.data;
  }
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${scopedKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (parsed && typeof parsed.updatedAt === "number" && now - parsed.updatedAt <= maxAgeMs) {
      memoryCache.set(scopedKey, parsed);
      return parsed.data;
    }
  } catch {
    // Ignore storage quota/JSON errors
  }
  return null;
}

export function setSwrCache<T>(key: string, data: T): void {
  const scopedKey = scopedSwrKey(key);
  const entry: CacheEntry<T> = { data, updatedAt: Date.now() };
  memoryCache.set(scopedKey, entry);
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${scopedKey}`, JSON.stringify(entry));
  } catch {
    // Non-fatal if sessionStorage is full
  }
}

/**
 * Purge every SWR entry (memory + sessionStorage) including legacy unscoped v1
 * entries. MUST be called on logout, login, and account switch so a different
 * account can never hydrate from the previous account's cached data.
 */
export function clearSwrCache(): void {
  memoryCache.clear();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key && isCacheStorageKey(key)) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Non-fatal — memory cache is already cleared
  }
}

export function invalidateSwrPrefix(prefix: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
  try {
    const fullPrefix = `${STORAGE_PREFIX}${prefix}`;
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // Non-fatal
  }
}
