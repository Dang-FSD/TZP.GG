/**
 * node:test suite for the SC2 poller state machine (DSK-P01/P02/P04/P05/P12
 * + the mandatory 3-2-1 countdown hold with its 3.5s fallback cap).
 *
 * A fake `127.0.0.1:6119` HTTP server serves mutable /ui + /game payloads;
 * tests drive `tick(nowMs)` with a simulated monotonic clock so debounce
 * (3 failures / 6s silence) and countdown timing are deterministic.
 */

import assert from "node:assert/strict";
import http from "node:http";
import { describe, test } from "node:test";
import {
  cleanSc2Name,
  COUNTDOWN_HOLD_MS,
  normalizeSc2Name,
  Sc2ClientPoller,
  type Sc2PollerEvent,
} from "../src/sc2Poller";

interface FakeGame {
  isReplay?: boolean;
  displayTime?: number;
  players?: Array<{ id?: number; name?: string; type?: string; race?: string; result?: string }>;
}

class FakeSc2Server {
  uiStatus = 200;
  screens: string[] = ["ScreenHome"];
  game: FakeGame = { displayTime: 0, players: [] };
  private server: http.Server | null = null;
  port = 0;

  async start(): Promise<void> {
    this.server = http.createServer((req, res) => {
      if (req.url === "/ui") {
        if (this.uiStatus !== 200) {
          res.writeHead(this.uiStatus).end("boom");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({ activeScreens: this.screens }),
        );
        return;
      }
      if (req.url === "/game") {
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(this.game));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    const address = this.server.address();
    this.port = typeof address === "object" && address ? address.port : 0;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }
}

function twoPlayers(selfName = "Hero", oppName = "Villain"): FakeGame["players"] {
  return [
    { id: 1, name: selfName, type: "user", race: "Terran", result: "Undecided" },
    { id: 2, name: oppName, type: "user", race: "Zerg", result: "Undecided" },
  ];
}

async function setup(events: Sc2PollerEvent[], selfNames: string[] = ["Hero"]) {
  const fake = new FakeSc2Server();
  await fake.start();
  const poller = new Sc2ClientPoller({
    baseUrl: fake.baseUrl,
    intervalMs: 10,
    inGameIntervalMs: 10,
    getSelfNames: () => selfNames,
    onTransition: (ev) => events.push(ev),
  });
  return { fake, poller };
}

const states = (events: Sc2PollerEvent[]) => events.map((e) => e.state);

describe("sc2Poller state machine", () => {
  test("lobby with stale ended players stays IDLE (DSK-P01)", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events);
    try {
      fake.screens = ["ScreenHome"];
      fake.game = {
        displayTime: 900,
        players: [
          { name: "Hero", result: "Win" },
          { name: "Villain", result: "Loss" },
        ],
      };
      await poller.tick(1000);
      assert.equal(poller.currentState, "IDLE");
      assert.deepEqual(states(events), []);
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("ScreenLoading wins over stale ended players -> LOADING", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events);
    try {
      fake.screens = ["ScreenLoading"];
      fake.game = {
        displayTime: 900,
        players: [
          { name: "Hero", race: "Terran", result: "Win" },
          { name: "Villain", race: "Zerg", result: "Loss" },
        ],
      };
      await poller.tick(1000);
      assert.equal(poller.currentState, "LOADING");
      assert.equal(events[0].opponentName, "Villain");
      assert.equal(events[0].opponentKnown, true);
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("score screen -> POST_GAME; allEnded from IN_GAME_PASSIVE -> POST_GAME", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events);
    try {
      fake.screens = [];
      fake.game = { displayTime: 300, players: twoPlayers() };
      await poller.tick(1000);
      assert.equal(poller.currentState, "IN_GAME_PASSIVE");

      fake.game = {
        displayTime: 320,
        players: [
          { name: "Hero", result: "Win" },
          { name: "Villain", result: "Loss" },
        ],
      };
      await poller.tick(2000);
      assert.equal(poller.currentState, "POST_GAME");

      // Fresh match, then score screen.
      fake.screens = ["ScreenScore"];
      fake.game = { displayTime: 400, players: twoPlayers() };
      await poller.tick(3000);
      assert.equal(poller.currentState, "POST_GAME");
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("watching a replay never enters LOADING (DSK-P05)", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events);
    try {
      fake.screens = ["ScreenLoading"];
      fake.game = { isReplay: true, displayTime: 0, players: twoPlayers() };
      await poller.tick(1000);
      assert.equal(poller.currentState, "IDLE");
      assert.ok(!states(events).includes("LOADING"));
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("LOADING survives 2 failed polls, leaves on the 3rd (DSK-P02)", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events);
    try {
      fake.screens = ["ScreenLoading"];
      fake.game = { displayTime: 0, players: twoPlayers() };
      await poller.tick(1000);
      assert.equal(poller.currentState, "LOADING");

      fake.uiStatus = 500;
      await poller.tick(1250);
      assert.equal(poller.currentState, "LOADING");
      await poller.tick(1500);
      assert.equal(poller.currentState, "LOADING");
      await poller.tick(1750);
      assert.equal(poller.currentState, "IDLE");
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("IN_GAME_PASSIVE stays silent through <6s of failures, leaves at >=6s", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events);
    try {
      fake.screens = [];
      fake.game = { displayTime: 120, players: twoPlayers() };
      await poller.tick(10_000);
      assert.equal(poller.currentState, "IN_GAME_PASSIVE");

      fake.uiStatus = 500;
      await poller.tick(15_999);
      assert.equal(poller.currentState, "IN_GAME_PASSIVE");
      await poller.tick(16_000);
      assert.equal(poller.currentState, "IDLE");
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("3-2-1 hold: stays LOADING passthrough while displayTime < 0.5, then IN_GAME at >= 0.5", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events);
    try {
      fake.screens = ["ScreenLoading"];
      fake.game = { displayTime: 0, players: twoPlayers() };
      await poller.tick(1000);
      assert.equal(poller.currentState, "LOADING");
      assert.notEqual(events.at(-1)?.popupPassthrough, true);

      // ScreenLoading gone, countdown running (displayTime 0.2 < 0.5).
      fake.screens = [];
      fake.game = { displayTime: 0.2, players: twoPlayers() };
      await poller.tick(2000);
      assert.equal(poller.currentState, "LOADING");
      assert.equal(events.at(-1)?.popupPassthrough, true);

      await poller.tick(3000);
      assert.equal(poller.currentState, "LOADING");

      // Countdown finished.
      fake.game = { displayTime: 0.5, players: twoPlayers() };
      await poller.tick(3100);
      assert.equal(poller.currentState, "IN_GAME_PASSIVE");
      assert.equal(events.at(-1)?.state, "IN_GAME_PASSIVE");
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("3-2-1 fallback: displayTime stuck < 0.5 leaves LOADING after 3.5s (Custom/Vs AI)", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events);
    try {
      fake.screens = ["ScreenLoading"];
      fake.game = { displayTime: 0, players: twoPlayers() };
      await poller.tick(0);
      assert.equal(poller.currentState, "LOADING");

      fake.screens = [];
      fake.game = { displayTime: 0, players: twoPlayers() };
      await poller.tick(1000); // leaves ScreenLoading here
      assert.equal(poller.currentState, "LOADING");
      await poller.tick(1000 + COUNTDOWN_HOLD_MS - 1);
      assert.equal(poller.currentState, "LOADING");
      await poller.tick(1000 + COUNTDOWN_HOLD_MS);
      assert.equal(poller.currentState, "IN_GAME_PASSIVE");
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("unknown self -> opponent unknown, never falls back to players[1] (DSK-P04)", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events, []);
    try {
      fake.screens = ["ScreenLoading"];
      fake.game = { displayTime: 0, players: twoPlayers("StrangerA", "StrangerB") };
      await poller.tick(1000);
      assert.equal(poller.currentState, "LOADING");
      assert.equal(events[0].opponentKnown, false);
      assert.equal(events[0].opponentName, undefined);
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("name cleaning decodes entities and strips clan/<sp/>/#tag", () => {
    assert.equal(cleanSc2Name("&lt;CLAN&gt;<sp/>Hero#12345"), "Hero");
    assert.equal(cleanSc2Name("[TZP]  Hero  "), "Hero");
    assert.equal(cleanSc2Name("<ABC>Hero<sp/>"), "Hero");
    assert.equal(normalizeSc2Name("&lt;CLAN&gt;HeRo#42"), "hero");
  });

  test("self matching uses cleaned names (clan + #tag on the :6119 side)", async () => {
    const events: Sc2PollerEvent[] = [];
    const { fake, poller } = await setup(events, ["Hero"]);
    try {
      fake.screens = ["ScreenLoading"];
      fake.game = {
        displayTime: 0,
        players: twoPlayers("&lt;CLAN&gt;<sp/>Hero#777", "[OPP]Villain"),
      };
      await poller.tick(1000);
      assert.equal(events[0].opponentName, "Villain");
      assert.equal(events[0].playerName, "Hero");
      assert.equal(events[0].opponentKnown, true);
    } finally {
      poller.stop();
      await fake.stop();
    }
  });

  test("loop() survives a throwing onTransition (DSK-P12)", async () => {
    const fake = new FakeSc2Server();
    await fake.start();
    let calls = 0;
    const seen: string[] = [];
    const poller = new Sc2ClientPoller({
      baseUrl: fake.baseUrl,
      intervalMs: 10,
      inGameIntervalMs: 10,
      getSelfNames: () => ["Hero"],
      onTransition: (ev) => {
        calls += 1;
        seen.push(ev.state);
        if (calls === 1) throw new Error("renderer exploded");
      },
    });
    try {
      fake.screens = ["ScreenHome"];
      fake.game = { displayTime: 0, players: [] };
      poller.start();
      await new Promise((r) => setTimeout(r, 60));
      // First transition is IDLE (state unchanged from initial IDLE -> no
      // event), so drive a real transition: LOADING, then POST_GAME.
      fake.screens = ["ScreenLoading"];
      fake.game = { displayTime: 0, players: twoPlayers() };
      await new Promise((r) => setTimeout(r, 120));
      assert.ok(seen.includes("LOADING"), "LOADING was delivered (and threw)");
      // The loop must still be alive afterwards: a later transition arrives.
      fake.screens = ["ScreenScore"];
      await new Promise((r) => setTimeout(r, 150));
      assert.ok(seen.includes("POST_GAME"), "loop kept polling after the throwing callback");
    } finally {
      poller.stop();
      await fake.stop();
    }
  });
});
