import assert from "node:assert/strict";
import test from "node:test";
import { BETA_SNAPSHOT_MIN_MATCHES } from "@tzp/shared-types";
import type { BetaProgressSnapshotReadyDTO } from "@tzp/shared-types";
import {
  betaSnapshotAnonymousLabel,
  buildBetaProgressSnapshot,
  type BetaSnapshotMatchRow,
} from "../src/modules/profile/profileRoutes.js";

const TEST_USER_ID = "64b7f0c2a1b2c3d4e5f6abcd";
const TEST_BATTLE_TAG = "HungNguyen#1423";

function row(day: number, overrides: Partial<BetaSnapshotMatchRow> = {}): BetaSnapshotMatchRow {
  return {
    playedAt: new Date(Date.UTC(2026, 0, day, 12, 0, 0)),
    race: "Terran",
    sq: 40,
    macroScore: 50,
    workersAt5m: 30,
    supplyBlockBefore6mSec: 20,
    badges: 0,
    ...overrides,
  };
}

function build(
  matches: BetaSnapshotMatchRow[],
  overrides: Partial<Parameters<typeof buildBetaProgressSnapshot>[0]> = {},
) {
  return buildBetaProgressSnapshot({
    userId: TEST_USER_ID,
    displayName: "Hung Nguyen",
    battleTag: TEST_BATTLE_TAG,
    mainRace: "Terran",
    raceFilter: "ALL",
    matches,
    drillsPassed: 0,
    now: new Date(Date.UTC(2026, 0, 15, 12, 0, 0)),
    ...overrides,
  });
}

function readySnapshot(matches: BetaSnapshotMatchRow[]): BetaProgressSnapshotReadyDTO {
  const snapshot = build(matches);
  assert.equal(snapshot.eligible, true);
  if (!snapshot.eligible) throw new Error("expected eligible snapshot");
  return snapshot;
}

function metric(snapshot: BetaProgressSnapshotReadyDTO, key: string) {
  const found = snapshot.metrics.find((entry) => entry.key === key);
  assert.ok(found, `missing metric ${key}`);
  return found;
}

/** Six games: the three oldest are clearly weaker than the three newest. */
const SIX_GAMES: BetaSnapshotMatchRow[] = [
  row(1, {
    workersAt5m: 28,
    supplyBlockBefore6mSec: 40,
    sq: 30,
    macroScore: 40,
    badges: 9,
  }),
  row(2, {
    workersAt5m: 30,
    supplyBlockBefore6mSec: 32,
    sq: 32,
    macroScore: 42,
    badges: 9,
  }),
  row(3, {
    workersAt5m: 32,
    supplyBlockBefore6mSec: 24,
    sq: 34,
    macroScore: 44,
    badges: 9,
  }),
  row(10, {
    workersAt5m: 38,
    supplyBlockBefore6mSec: 14,
    sq: 52,
    macroScore: 60,
    badges: 2,
  }),
  row(11, {
    workersAt5m: 40,
    supplyBlockBefore6mSec: 12,
    sq: 56,
    macroScore: 62,
    badges: 1,
  }),
  row(12, {
    workersAt5m: 42,
    supplyBlockBefore6mSec: 10,
    sq: 60,
    macroScore: 64,
    badges: 2,
  }),
];

test("DEPLOY-6 beta snapshot: fewer than 4 analyzed games returns the progress lock", () => {
  const snapshot = build([row(1), row(2), row(3)]);

  assert.deepEqual(snapshot, {
    eligible: false,
    matchesCount: 3,
    minRequired: BETA_SNAPSHOT_MIN_MATCHES,
  });
});

test("DEPLOY-6 beta snapshot: 6+ games compare the first 3 against the latest 3", () => {
  const snapshot = readySnapshot(SIX_GAMES);

  assert.equal(snapshot.preliminary, false);
  assert.equal(snapshot.matchesCount, 6);
  assert.equal(snapshot.baseline.matches, 3);
  assert.equal(snapshot.current.matches, 3);
  assert.equal(snapshot.baseline.from, new Date(Date.UTC(2026, 0, 1, 12)).toISOString());
  assert.equal(snapshot.current.to, new Date(Date.UTC(2026, 0, 12, 12)).toISOString());

  const workers = metric(snapshot, "workersAt5m");
  assert.equal(workers.baseline, 30);
  assert.equal(workers.current, 40);
  assert.equal(workers.delta, 10);
  assert.equal(workers.deltaPct, 33.3);
  assert.equal(workers.improved, true);

  const supply = metric(snapshot, "supplyBlockBefore6mSec");
  assert.equal(supply.baseline, 32);
  assert.equal(supply.current, 12);
  assert.equal(supply.delta, -20);
  assert.equal(supply.deltaPct, -62.5);
  assert.equal(supply.improved, true, "lower supply block time is an improvement");

  const sq = metric(snapshot, "spendingQuotient");
  assert.equal(sq.baseline, 32);
  assert.equal(sq.current, 56);
  assert.equal(sq.delta, 24);
  assert.equal(sq.improved, true);

  const macro = metric(snapshot, "macroScore");
  assert.equal(macro.baseline, 42);
  assert.equal(macro.current, 62);
  assert.equal(macro.improved, true);

  assert.equal(snapshot.macroRank.baseline.score, 42);
  assert.equal(snapshot.macroRank.current.score, 62);
  assert.notEqual(
    snapshot.macroRank.baseline.displayLabel,
    snapshot.macroRank.current.displayLabel,
  );

  // Badges are counted only on the latest-3 window (3 baseline badges are ignored).
  assert.equal(snapshot.badgesEarned, 5);
});

test("DEPLOY-6 beta snapshot: 4-5 games split halves and flag preliminary", () => {
  const five = readySnapshot(SIX_GAMES.slice(0, 5));

  assert.equal(five.preliminary, true);
  assert.equal(five.matchesCount, 5);
  assert.equal(five.baseline.matches, 2);
  assert.equal(five.current.matches, 3);
  assert.equal(metric(five, "workersAt5m").baseline, 29);
  assert.equal(metric(five, "workersAt5m").current, 36.7);

  const four = readySnapshot(SIX_GAMES.slice(0, 4));
  assert.equal(four.preliminary, true);
  assert.equal(four.baseline.matches, 2);
  assert.equal(four.current.matches, 2);
});

test("DEPLOY-6 beta snapshot: anonymize replaces BattleTag with a stable 4-char suffix", () => {
  const anonymous = readySnapshot(SIX_GAMES);
  const anonymized = build(SIX_GAMES, { anonymize: true });
  assert.equal(anonymized.eligible, true);
  if (!anonymized.eligible) return;

  // Stable real identities first.
  assert.equal(anonymous.tester.displayName, TEST_BATTLE_TAG);
  assert.equal(anonymous.tester.battleTag, TEST_BATTLE_TAG);
  assert.equal(anonymous.anonymized, false);

  assert.equal(anonymized.tester.displayName, "TZP Beta Tester #ABCD");
  assert.equal(anonymized.tester.battleTag, null);
  assert.equal(anonymized.anonymized, true);
  assert.equal(betaSnapshotAnonymousLabel("abc"), "TZP Beta Tester #0ABC");

  // Aggregated metrics must not change when only the name is masked.
  assert.deepEqual(anonymized.metrics, anonymous.metrics);
});

test("DEPLOY-6 beta snapshot: tester meta tracks active days, drill passes and race", () => {
  const snapshot = readySnapshot(SIX_GAMES);

  // First game Jan 1, `now` Jan 15.
  assert.equal(snapshot.tester.daysActive, 14);
  assert.equal(snapshot.tester.matchesAnalyzed, 6);
  assert.equal(snapshot.tester.race, "Terran");

  const withDrills = build(SIX_GAMES, { drillsPassed: 3 });
  assert.equal(withDrills.eligible, true);
  if (!withDrills.eligible) return;
  assert.equal(withDrills.drillsPassed, 3);
  // The latest-3 window contains 5 badges even though drills were passed.
  assert.equal(withDrills.badgesEarned, 5);

  const zergOnly = build(
    SIX_GAMES.map((entry) => ({ ...entry, race: "Zerg" as const })),
    { raceFilter: "Zerg", mainRace: "Zerg" },
  );
  assert.equal(zergOnly.eligible, true);
  if (!zergOnly.eligible) return;
  assert.equal(zergOnly.tester.race, "Zerg");
  assert.equal(zergOnly.race, "Zerg");
});

test("DEPLOY-6 beta snapshot: drill passes only count inside the latest window", () => {
  const withDatedDrills = build(SIX_GAMES, {
    drillPassDates: [
      new Date(Date.UTC(2026, 0, 11, 12)), // inside the latest window
      new Date(Date.UTC(2026, 0, 12, 8)), // inside the latest window
      new Date(Date.UTC(2026, 0, 2, 12)), // baseline window — excluded
      new Date(Date.UTC(2026, 0, 20, 12)), // future/out of window — excluded
    ],
  });

  assert.equal(withDatedDrills.eligible, true);
  if (!withDatedDrills.eligible) return;
  assert.equal(withDatedDrills.drillsPassed, 2);

  // An explicit empty history must not fall back to the scalar.
  const noPasses = build(SIX_GAMES, { drillPassDates: [], drillsPassed: 9 });
  assert.equal(noPasses.eligible, true);
  if (!noPasses.eligible) return;
  assert.equal(noPasses.drillsPassed, 0);
});
