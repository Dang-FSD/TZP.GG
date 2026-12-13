/**
 * Warden-Safe StarCraft II Client API Poller (`http://127.0.0.1:6119/ui` & `/game`).
 * - Uses explicit `127.0.0.1` + HTTP Keep-Alive agent (300ms timeout) to eliminate Windows IPv6/DNS lag.
 * - Adaptive polling: 250ms in IDLE/LOADING/POST_GAME, 2000ms in IN_GAME_PASSIVE.
 * - Decision order: `ScreenLoading` (never for replays) wins over stale ended
 *   players; score screen or `allEnded && screens empty` from IN_GAME_PASSIVE
 *   -> POST_GAME; lobby screens -> IDLE regardless of stale player results.
 * - Glitch debounce: 3 consecutive failed polls leave LOADING; IN_GAME_PASSIVE
 *   needs >= 6s of silence before it is abandoned (100% silent meanwhile).
 * - 3-2-1 countdown hold: after `ScreenLoading` disappears the popup stays in
 *   LOADING with `popupPassthrough` while `displayTime < 0.5`, until either
 *   `displayTime >= 0.5` or 3.5s elapse (Custom/Vs-AI fallback).
 * - Never self-scouts: when "you" cannot be identified the opponent is
 *   reported unknown (`opponentKnown: false`) — never `players[1]` by guess.
 * - Zero memory reading, zero overlays during gameplay.
 */

import http from "node:http";
import { performance } from "node:perf_hooks";

export type Sc2LiveState = "IDLE" | "LOADING" | "IN_GAME_PASSIVE" | "POST_GAME";

export interface Sc2PollerEvent {
  state: Sc2LiveState;
  detectedAtMs: number;
  playerName?: string;
  playerRace?: string;
  opponentName?: string;
  opponentRace?: string;
  opponentType?: "user" | "computer";
  aiDifficulty?: string;
  /** False when "you" could not be identified — opponent fields are unknown. */
  opponentKnown?: boolean;
  /** True during the 3-2-1 countdown hold: popup must ignore mouse events. */
  popupPassthrough?: boolean;
  displayTime?: number;
}

interface Sc2UiResponse {
  activeScreens?: string[];
}

interface Sc2GamePlayer {
  id?: number;
  name?: string;
  type?: string;
  race?: string;
  result?: string;
}

interface Sc2GameResponse {
  isReplay?: boolean;
  displayTime?: number;
  players?: Sc2GamePlayer[];
}

const FAST_POLL_MS = 250;
const IN_GAME_POLL_MS = 2000;
const LOCAL_HTTP_TIMEOUT_MS = 300;

/** Consecutive failed polls required before LOADING is abandoned. */
export const LOADING_FAILURE_LIMIT = 3;
/** Silence required before IN_GAME_PASSIVE is abandoned. */
export const IN_GAME_SILENCE_MS = 6000;
/** Countdown hold: displayTime below this keeps the popup (passthrough). */
export const COUNTDOWN_DISPLAY_TIME_SEC = 0.5;
/** Countdown hold hard cap since ScreenLoading disappeared (Custom/Vs-AI). */
export const COUNTDOWN_HOLD_MS = 3500;

/**
 * Clean a raw `:6119` display name: decode HTML entities (`&lt;CLAN&gt;`),
 * strip `<sp/>` and any `<...>`/`[...]` clan tags anywhere in the string,
 * drop the `#12345` BattleTag suffix, collapse whitespace. Case preserved.
 */
export function cleanSc2Name(raw?: string): string {
  return String(raw || "")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/<[^>]*>/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/#\d+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Lower-cased cleaned name used for self matching. */
export function normalizeSc2Name(raw?: string): string {
  return cleanSc2Name(raw).toLowerCase();
}

export class Sc2ClientPoller {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private state: Sc2LiveState = "IDLE";
  private lastLoadingOppKey = "";
  private lastLoadingPassthrough = false;
  private consecutiveFailures = 0;
  private lastSuccessfulPollAtMs = performance.now();
  private loadingScreenLeftAtMs: number | null = null;
  private readonly host: string;
  private readonly port: number;
  private readonly fastIntervalMs: number;
  private readonly inGameIntervalMs: number;
  private readonly agent: http.Agent;
  private readonly onTransition: (ev: Sc2PollerEvent) => void;
  private readonly getSelfNames: () => string[];

  constructor(options: {
    baseUrl?: string;
    intervalMs?: number;
    inGameIntervalMs?: number;
    onTransition: (ev: Sc2PollerEvent) => void;
    getSelfNames?: () => string[];
  }) {
    const parsed = new URL(options.baseUrl || "http://127.0.0.1:6119");
    // Always normalize localhost -> 127.0.0.1 to prevent Windows IPv6 resolution delay
    this.host = parsed.hostname === "localhost" ? "127.0.0.1" : parsed.hostname;
    this.port = Number(parsed.port || 6119);
    this.fastIntervalMs = options.intervalMs ?? FAST_POLL_MS;
    this.inGameIntervalMs = options.inGameIntervalMs ?? IN_GAME_POLL_MS;
    this.onTransition = options.onTransition;
    this.getSelfNames = options.getSelfNames ?? (() => []);
    this.agent = new http.Agent({
      keepAlive: true,
      keepAliveMsecs: 15_000,
      maxSockets: 4,
    });
  }

  get currentState(): Sc2LiveState {
    return this.state;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.agent.destroy();
  }

  private async loop(): Promise<void> {
    if (!this.running) return;
    try {
      await this.tick();
    } catch (err) {
      // A throwing tick()/onTransition must never kill the poll loop (DSK-P12).
      console.warn(
        "[TZP.GG Poller] tick failed; continuing to poll:",
        err instanceof Error ? err.message : err,
      );
    } finally {
      if (this.running) {
        const delay = this.state === "IN_GAME_PASSIVE" ? this.inGameIntervalMs : this.fastIntervalMs;
        this.timer = setTimeout(() => {
          void this.loop();
        }, delay);
      }
    }
  }

  private fetchJson<T>(endpoint: string): Promise<T | null> {
    return new Promise((resolve) => {
      const req = http.request(
        {
          hostname: this.host,
          port: this.port,
          path: endpoint,
          method: "GET",
          agent: this.agent,
          timeout: LOCAL_HTTP_TIMEOUT_MS,
          headers: { Connection: "keep-alive", Accept: "application/json" },
        },
        (res) => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.resume();
            resolve(null);
            return;
          }
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            try {
              const raw = Buffer.concat(chunks).toString("utf-8");
              resolve(JSON.parse(raw) as T);
            } catch {
              resolve(null);
            }
          });
        },
      );
      req.on("timeout", () => {
        req.destroy();
        resolve(null);
      });
      req.on("error", () => {
        resolve(null);
      });
      req.end();
    });
  }

  async tick(nowMs: number = performance.now()): Promise<void> {
    // Query `/ui` and `/game` in parallel over Keep-Alive socket (< 5ms on 127.0.0.1).
    // `nowMs` is injectable so tests can drive the debounce/countdown clocks
    // deterministically; production callers use the monotonic default.
    const [ui, game] = await Promise.all([
      this.fetchJson<Sc2UiResponse>("/ui"),
      this.fetchJson<Sc2GameResponse>("/game"),
    ]);

    if (!ui) {
      this.registerPollFailure(nowMs);
      return;
    }
    this.consecutiveFailures = 0;
    this.lastSuccessfulPollAtMs = nowMs;

    // Watching a replay never pops the scout popup and never auto-uploads.
    if (game?.isReplay) {
      this.loadingScreenLeftAtMs = null;
      this.transition("IDLE", null, nowMs);
      return;
    }

    const screens = ui.activeScreens ?? [];
    const joined = screens.join(" ").toLowerCase();
    const players = game?.players ?? [];
    const displayTime = Number(game?.displayTime ?? 0);
    const hasTwoPlayers = Boolean(game && players.length >= 2);
    const allEnded =
      hasTwoPlayers &&
      players.every((p) => p.result && p.result.toLowerCase() !== "undecided");
    const previousState = this.state;

    // 1. LOADING wins over everything else (stale ended players from the
    //    previous match linger in /game while the next map loads).
    if (joined.includes("loading")) {
      this.loadingScreenLeftAtMs = null;
      this.transition("LOADING", this.pickMatchPlayers(game), nowMs, {
        popupPassthrough: false,
        displayTime,
      });
      return;
    }

    // 2. Score screen -> POST_GAME. allEnded only counts from inside a match:
    //    SC2 keeps the previous game's results in the lobby forever.
    if (joined.includes("score")) {
      this.loadingScreenLeftAtMs = null;
      this.transition("POST_GAME", null, nowMs, { displayTime });
      return;
    }
    if (allEnded && screens.length === 0 && previousState === "IN_GAME_PASSIVE") {
      this.loadingScreenLeftAtMs = null;
      this.transition("POST_GAME", null, nowMs, { displayTime });
      return;
    }

    // 3. Any other visible screen is the lobby/menus -> IDLE, stale results
    //    in /game notwithstanding.
    if (screens.length > 0) {
      this.loadingScreenLeftAtMs = null;
      this.transition("IDLE", null, nowMs, { displayTime });
      return;
    }

    // 4. No screens: in-game (or the 3-2-1 countdown right after loading).
    if (previousState === "LOADING") {
      if (this.loadingScreenLeftAtMs === null) this.loadingScreenLeftAtMs = nowMs;
      const sinceLoadingScreen = nowMs - this.loadingScreenLeftAtMs;
      if (displayTime >= COUNTDOWN_DISPLAY_TIME_SEC || sinceLoadingScreen >= COUNTDOWN_HOLD_MS) {
        this.loadingScreenLeftAtMs = null;
        this.transition("IN_GAME_PASSIVE", null, nowMs, { displayTime });
        return;
      }
      // Countdown hold: stay LOADING, popup passes mouse events through.
      this.transition("LOADING", this.pickMatchPlayers(game), nowMs, {
        popupPassthrough: true,
        displayTime,
      });
      return;
    }

    if (game && (hasTwoPlayers || displayTime > 0)) {
      this.transition("IN_GAME_PASSIVE", null, nowMs, { displayTime });
      return;
    }

    // Earliest loading signal when we were not already in LOADING: two
    // players present at displayTime === 0 before ScreenLoading reports.
    if (hasTwoPlayers && displayTime === 0) {
      this.transition("LOADING", this.pickMatchPlayers(game), nowMs, {
        popupPassthrough: false,
        displayTime,
      });
      return;
    }

    this.transition("IDLE", null, nowMs, { displayTime });
  }

  private registerPollFailure(nowMs: number): void {
    this.consecutiveFailures += 1;
    if (this.state === "LOADING" && this.consecutiveFailures >= LOADING_FAILURE_LIMIT) {
      this.loadingScreenLeftAtMs = null;
      this.transition("IDLE", null, nowMs);
      return;
    }
    if (
      this.state === "IN_GAME_PASSIVE" &&
      nowMs - this.lastSuccessfulPollAtMs >= IN_GAME_SILENCE_MS
    ) {
      this.transition("IDLE", null, nowMs);
    }
    // IDLE/POST_GAME simply stay put on failures; LOADING/IN_GAME_PASSIVE
    // ride out SC2's 0.4-1.5s hitches per the debounce rules above.
  }

  private normalizeName(raw?: string): string {
    return normalizeSc2Name(raw);
  }

  private extractAiDifficulty(name?: string): string {
    const raw = String(name || "");
    const paren = raw.match(/\(([^)]+)\)/);
    if (paren?.[1]) return paren[1].trim();
    const known = ["Very Easy", "Easy", "Medium", "Harder", "Very Hard", "Hard", "Elite", "Cheater"];
    for (const lvl of known) {
      if (raw.toLowerCase().includes(lvl.toLowerCase())) return lvl;
    }
    return "Standard";
  }

  private pickMatchPlayers(game: Sc2GameResponse | null): {
    playerName?: string;
    playerRace?: string;
    opponentName?: string;
    opponentRace?: string;
    opponentType?: "user" | "computer";
    aiDifficulty?: string;
    opponentKnown?: boolean;
  } | null {
    if (!game?.players || game.players.length < 2) return null;

    // 1. Custom / Vs. A.I. detection (the single human is the local player)
    const computerPlayer = game.players.find(
      (p) =>
        String(p.type || "").toLowerCase() === "computer" ||
        /^a\.?i\.?\s*\d*/i.test(String(p.name || "").trim()),
    );
    const humanPlayers = game.players.filter(
      (p) =>
        String(p.type || "").toLowerCase() !== "computer" &&
        !/^a\.?i\.?\s*\d*/i.test(String(p.name || "").trim()),
    );
    if (computerPlayer && humanPlayers.length === 1) {
      const selfP = humanPlayers[0];
      return {
        playerName: cleanSc2Name(selfP?.name),
        playerRace: selfP?.race,
        opponentName: cleanSc2Name(computerPlayer.name) || "A.I. 1",
        opponentRace: computerPlayer.race || "Random",
        opponentType: "computer",
        aiDifficulty: this.extractAiDifficulty(computerPlayer.name),
        opponentKnown: true,
      };
    }

    // 2. Identify self by cleaned character name. NEVER guess: when self is
    //    not uniquely identified (signed out, barcode, ambiguous names) the
    //    opponent stays unknown and no MMR lookup may be issued for it.
    const selfSet = new Set(this.getSelfNames().map((n) => this.normalizeName(n)).filter(Boolean));
    const selfCandidates =
      selfSet.size > 0
        ? game.players.filter((p) => selfSet.has(this.normalizeName(p.name)))
        : [];
    if (selfCandidates.length !== 1) {
      const onlySelf = selfCandidates[0];
      return {
        playerName: onlySelf ? cleanSc2Name(onlySelf.name) : undefined,
        playerRace: onlySelf?.race,
        opponentKnown: false,
      };
    }
    const selfPlayer = selfCandidates[0];
    const oppPlayer = game.players.find((p) => p !== selfPlayer);
    if (!oppPlayer) {
      return {
        playerName: cleanSc2Name(selfPlayer.name),
        playerRace: selfPlayer.race,
        opponentKnown: false,
      };
    }

    const isComp =
      String(oppPlayer?.type || "").toLowerCase() === "computer" ||
      /^a\.?i\.?\s*\d*/i.test(String(oppPlayer?.name || "").trim());

    return {
      playerName: cleanSc2Name(selfPlayer.name),
      playerRace: selfPlayer.race,
      opponentName: cleanSc2Name(oppPlayer.name),
      opponentRace: oppPlayer.race,
      opponentType: isComp ? "computer" : "user",
      aiDifficulty: isComp ? this.extractAiDifficulty(oppPlayer.name) : undefined,
      opponentKnown: true,
    };
  }

  private transition(
    next: Sc2LiveState,
    matchPlayers?: {
      playerName?: string;
      playerRace?: string;
      opponentName?: string;
      opponentRace?: string;
      opponentType?: "user" | "computer";
      aiDifficulty?: string;
      opponentKnown?: boolean;
    } | null,
    detectedAtMs = performance.now(),
    meta?: { popupPassthrough?: boolean; displayTime?: number },
  ): void {
    const popupPassthrough = next === "LOADING" && meta?.popupPassthrough === true;
    const oppKey = matchPlayers
      ? `${matchPlayers.opponentName || ""}|${matchPlayers.opponentRace || ""}|${matchPlayers.opponentType || ""}|${matchPlayers.opponentKnown ?? ""}`
      : "";

    if (next === this.state) {
      if (
        next === "LOADING" &&
        (oppKey !== this.lastLoadingOppKey || popupPassthrough !== this.lastLoadingPassthrough)
      ) {
        this.lastLoadingOppKey = oppKey;
        this.lastLoadingPassthrough = popupPassthrough;
        this.onTransition({
          state: "LOADING",
          detectedAtMs,
          ...matchPlayers,
          popupPassthrough,
          displayTime: meta?.displayTime,
        });
      }
      return;
    }

    this.state = next;
    this.lastLoadingOppKey = next === "LOADING" ? oppKey : "";
    this.lastLoadingPassthrough = popupPassthrough;
    this.onTransition({
      state: next,
      detectedAtMs,
      ...matchPlayers,
      ...(next === "LOADING" ? { popupPassthrough } : {}),
      displayTime: meta?.displayTime,
    });
  }
}
