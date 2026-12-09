/**
 * Warden-Safe StarCraft II Client API Poller (`http://localhost:6119/ui` & `/game`).
 * Strict 4-state machine: IDLE -> LOADING -> IN_GAME_PASSIVE -> POST_GAME.
 * Zero memory reading, zero overlays, 100% silent during IN_GAME_PASSIVE.
 */

export type Sc2LiveState = "IDLE" | "LOADING" | "IN_GAME_PASSIVE" | "POST_GAME";

export interface Sc2PollerEvent {
  state: Sc2LiveState;
  opponentName?: string;
  opponentRace?: string;
}

interface Sc2UiResponse {
  activeScreens?: string[];
}

interface Sc2GameResponse {
  isReplay?: boolean;
  displayTime?: number;
  players?: Array<{
    id?: number;
    name?: string;
    type?: string;
    race?: string;
    result?: string;
  }>;
}

export class Sc2ClientPoller {
  private timer: NodeJS.Timeout | null = null;
  private state: Sc2LiveState = "IDLE";
  private readonly baseUrl: string;
  private readonly intervalMs: number;
  private readonly onTransition: (ev: Sc2PollerEvent) => void;

  constructor(options: {
    baseUrl?: string;
    intervalMs?: number;
    onTransition: (ev: Sc2PollerEvent) => void;
  }) {
    this.baseUrl = (options.baseUrl || "http://127.0.0.1:6119").replace(/\/$/, "");
    this.intervalMs = options.intervalMs ?? 1500;
    this.onTransition = options.onTransition;
  }

  get currentState(): Sc2LiveState {
    return this.state;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    void this.tick();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async fetchJson<T>(endpoint: string): Promise<T | null> {
    try {
      const resp = await fetch(`${this.baseUrl}${endpoint}`, {
        signal: AbortSignal.timeout(900),
      });
      if (!resp.ok) return null;
      return (await resp.json()) as T;
    } catch {
      return null;
    }
  }

  async tick(): Promise<void> {
    const ui = await this.fetchJson<Sc2UiResponse>("/ui");
    if (!ui) {
      this.transition("IDLE");
      return;
    }

    const screens = ui.activeScreens ?? [];
    const joined = screens.join(" ").toLowerCase();

    if (joined.includes("loading")) {
      const game = await this.fetchJson<Sc2GameResponse>("/game");
      const opp = this.pickOpponent(game);
      this.transition("LOADING", opp?.name, opp?.race);
      return;
    }

    if (joined.includes("score")) {
      this.transition("POST_GAME");
      return;
    }

    // Empty activeScreens means SC2 is actively in a live match or replay
    if (screens.length === 0) {
      const game = await this.fetchJson<Sc2GameResponse>("/game");
      if (game && !game.isReplay && (game.players?.length ?? 0) >= 2) {
        const allEnded = game.players!.every(
          (p) => p.result && p.result.toLowerCase() !== "undecided",
        );
        if (allEnded) {
          this.transition("POST_GAME");
        } else {
          // Strictly silent in-game compliance (zero alerts/hints!)
          this.transition("IN_GAME_PASSIVE");
        }
        return;
      }
    }

    this.transition("IDLE");
  }

  private pickOpponent(game: Sc2GameResponse | null): { name?: string; race?: string } | null {
    if (!game?.players || game.players.length < 2) return null;
    // In 1v1, pick slot 2 (or non-local opponent); backend resolves by player name
    const candidate = game.players[1] ?? game.players[0];
    return {
      name: candidate?.name,
      race: candidate?.race,
    };
  }

  private transition(next: Sc2LiveState, opponentName?: string, opponentRace?: string): void {
    if (next === this.state) return;
    this.state = next;
    this.onTransition({ state: next, opponentName, opponentRace });
  }
}
