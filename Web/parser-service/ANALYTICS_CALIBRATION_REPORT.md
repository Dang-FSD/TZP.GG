# TZP.GG — Deterministic Analytics Audit & Calibration Report (v2)

> **Module:** `Web/parser-service` · **Game Standard:** StarCraft II: Legacy of the Void (LotV — 12-worker start, Faster `22.4 loops/s`) · **Schema Contract:** `ANALYSIS_SCHEMA_VERSION = "2.0"` (`100%` backward-compatible with `Web/server` & existing MongoDB documents) · **Invariants Preserved:** `real_sec = round(gameloops / 22.4)`, `overall_score = round((macro_score + micro_score) / 2)`, `safe_trade_ratio <= 9.99`, 100% deterministic & reproducible.

---

## 1. Forensic Audit of v1 Formulas & Structural Biases

### 1.1. Supply Block Measurement (`extractor.py` & `parser_adapter.py`)
- **v1 Behavior:**
  1. Modern Patch 5.0.14+ replays (`base_build 94137 / 98745`) fall through Tier 1 (`zephyrus_sc2_parser`, which lacks `gamedata.93333+`) into Tier 2 (`_parse_with_sc2reader`).
  2. `_parse_with_sc2reader` and `_parse_with_s2protocol` computed `supply_blocks` solely via `extract_supply_blocks_from_timeline(tl)` over `SPlayerStatsEvent` / `PlayerStatsEvent` snapshots emitted every **`160` gameloops (`160 / 22.4 = 7.143s`)**.
  3. Any brief `1–3s` cap touch at a snapshot boundary was quantized upward into **`7s` or `14s`** (waiting for the next `PlayerStatsEvent` rather than ending at the exact `UnitDoneEvent` / `Overlord UnitBornEvent` gameloop).
  4. Only the first `15s` and `supply_cap == 200` were excluded: standard LotV **14-Depot / 14-Pylon / 14-Overlord (and Zerg Extractor-Trick `15/14`)** touches during `00:20–00:45` (`supply_cap <= 15`) were penalized identically to forgotten mid-game supply blocks, and `198/200` or `199/200` army states with 2-supply units could still trigger false blocks.
  5. Late-game chaotic multi-prong supply snipes at `16:00+` carried the exact same penalty weight per second as golden-window (`01:15–07:00`) supply blocks.

### 1.2. Macro Scoring, Worker Targets & Spending Quotient (`benchmarks.json` & `benchmark_loader.py`)
- **v1 Behavior:**
  - Fixed weights: `SQ (35%) + Supply Block % (25%) + Workers @ 05:00 & 07:00 (25%) + Early Unspent Float 01:00–07:00 (15%)`.
  - **Outdated Pre-LotV SQ Scale + Low-Income Blind Spot:** `benchmarks.json` anchored `Platinum = 68, Diamond = 75, Master = 84, Grandmaster = 92`, while `calculate_spending_quotient` clamped `SQ` at `130`. In 12-worker Faster LotV, median Platinum/Diamond ladder `SQ` is already `~86–97` and EWC Pro `SQ` is `125–145`. Worse, with no **low-income adequacy guard**, a 62-APM 1-base player stuck on `20` workers (`~800/min` collection rate) spending down to `150` minerals achieved `SQ 89` (`96/100` GM SQ subscore!).
  - **Unreachable Theoretical Worker Benchmarks:** v1 demanded **`50 / 68` (Terran)**, **`56 / 74` (Protoss)**, and **`62 / 80` (Zerg)** at `05:00 / 07:00` for Grandmaster, with `1.00x` multipliers for `TvP` and `PvT`. In real EWC 2025 tournament play, Orbital Command morphs (`25s` each), safety Queens/Units, and `TvP`/`PvT` tech pressure mean even **Clem, ByuN, Serral, and Classic** average **`39–42` (T), `43–46` (P), and `48–52` (Z)** workers at `05:00`!
  - **2-Base Timing Misclassification (`_detect_terran`):** Standard `1-1-1 Reaper Fast Expand` into a crisp 2-base Bio-Tank-Medivac push (dropping a follow-up 3rd CC at `06:15` that finishes at `07:29`, after `07:00`) was hardcoded as `"macro"` and punished against 3-base `64–68` worker targets at `07:00`.
  - **Harass Penalty Conflation:** `estimate_performance_rank` scored only `workers_alive` at `05:00` / `07:00`, punishing a player who produced `42` workers on time but lost `6` to an Oracle/Mine drop identically to a player who forgot worker production for a full minute.

### 1.3. Micro / Combat Scoring (`benchmark_loader.py` & `snowball_tracer.py`)
- **v1 Behavior:**
  - Fixed weights: `Weighted Trade Ratio (50%) + Preservation Composite (25%) + Raw APM (25%)`.
  - **Double-Counted Trade Ratio (`75%` of Micro) & Low GM Ceiling:** `trade_curve` hit `98/100` at just `1.75x` plus up to `+5.0` flat bonus for winning fights (`100/100`), while `preservation_composite` weighted `opp_lost / (p_lost + opp_lost)` at `65%` (algebraically `trade / (1 + trade)`).
  - **Zero Sample-Size (Bayesian) Damping:** A short `< 10:00` match with only `1–2` engagements (`~3,500` total value traded) could reach `96–100 (Grandmaster)` as easily as a 20-minute macro war with `20,000+` value traded across `6` fights.
  - **Zero Lanchester Army-Advantage or Opponent-Resistance Scaling:** Entering a fight with `2x` more army value naturally produces `>2.5x` trades via Lanchester's Square Law even with plain A-move; meanwhile, trading `1.5x` against a `350 APM` EWC Pro was scored lower than trading `2.5x` against an `85 APM` opponent (`171 vs 85 APM = 2.00x` missed `detect_one_sided_match`'s `2.20x` cliff).

### 1.4. Forensic Proof of Phenomenon A & Phenomenon B (`Lockdown LE (23).SC2Replay`)
Direct trace of `Lockdown LE (23).SC2Replay` (`TLOU [T]` vs `Battery [T]`, `573s = 09:33` Faster):
- **Phenomenon A (Fake `Macro 84 Diamond 1` Ceiling):**
  - `TLOU` started first `SupplyDepot` at `00:17` (`completed_sec = 00:39`), briefly touching `15/15` during `00:27–00:39` (`12s` raw) and maintaining **`0.0s` supply block for the remaining `08:54` of the match**. Quantized `PlayerStatsEvent` inflated `[29s, 43s]` to **`14.0s` (`2.44%`)**.
  - `TLOU` executed a crisp 2-base `2-1-1` Bio-Tank-Medivac timing (`natural` done `02:43`, 3rd CC done `07:29`, `34 SCV @ 05:00`, `41 SCV @ 07:00`, `SQ 98`, `avg early float 230.3`), but v1 graded `34 / 41` SCVs against 3-base macro targets (`47.5 / 64.6` GM TvT), dragging worker subscores down to `56.6` and capping Macro at **`84 (Diamond 1)`**.
- **Phenomenon B (`Micro 96 Grandmaster` Inflation):**
  - Only **2 engagements** occurred (`E1: 275 lost vs 1025 killed = 3.73x`; `E2: 3225 vs 2525 army lead, 800 lost vs 1425 killed = 1.78x`), totaling **`3,525` resources traded** against an **`85.4 APM`** opponent (`TLOU: 170.7 APM`, `2.00x` pace gap < `2.20x` one-sided threshold).
  - v1 awarded `trade_score = 100.0 (50%) + pres_score = 96.6 (25%) + apm_score = 85.8 (25%) = 95.6` → **`96 (Grandmaster)`**.

---

## 2. Empirical Corpus Distributions (`358` Real `.SC2Replay` Files)

Using `scripts/calibrate_benchmarks.py`, we evaluated **358 real `.SC2Replay` files** (`436` valid 1v1 human player-match perspectives with `duration >= 180s`):
- **`pro_replays` (`113` matches → `226` player samples):** EWC 2025 tournament pack (*Serral, Clem, ByuN, Reynor, Solar, Classic, Cure, HeroMarine, Astrea, ShoWTimE, Lambo, Rogue, SHIN*).
- **`ladder_replays` (`245` files → `210` valid 1v1 human samples >= 180s; `140` skipped under 180s / AI / custom):** Real multi-race ladder pack (`APM P10=53.6, P50=137.2, P90=181.9`).

### 2.1. Empirical LotV Telemetry Percentiles (Ground Truth)

| Telemetry Metric | EWC 2025 Pro (`n=226`) P25 / **P50** / P75 / P90 | Ladder Corpus (`n=210`) P25 / **P50** / P75 / P90 |
|---|---|---|
| **Spending Quotient (`SQ`, unclamped 145)** | `126.2` / **`141.5`** / `145.0` / `145.0` | `73.0` / **`86.0`** / `101.8` / `113.0` |
| **Faster APM (`22.4 loops/s`)** | `308.4` / **`355.7`** / `407.9` / `453.2` | `83.5` / **`137.2`** / `165.2` / `181.9` |
| **Workers @ `05:00` (All Races)** | `38.0` / **`43.0`** / `47.0` / `52.0` | `26.0` / **`29.0`** / `34.0` / `37.9` |
| **Workers @ `07:00` (All Races)** | `49.8` / **`58.5`** / `67.0` / `73.0` | `31.0` / **`39.0`** / `46.0` / `52.3` |
| **Avg Early Mineral Float (`01:00–07:00`)** | `149.0` / **`167.1`** / `188.9` / `215.9` | `210.9` / **`263.4`** / `337.4` / `432.9` |
| **1s Raw Supply Block (`s`)** | `32.0` / **`49.0`** / `70.0` / `86.5` | `21.0` / **`46.0`** / `69.8` / `95.0` |
| **1s Penalized Supply Block (`>=01:15`, `<198`) (`s`)** | `17.0` / **`29.5`** / `46.8` / `66.5` | `6.5` / **`32.0`** / `52.0` / `79.3` |
| **Penalized Supply Block (`%` of duration)** | `2.6%` / **`4.2%`** / `6.0%` / `9.4%` | `1.1%` / **`4.0%`** / `7.3%` / `11.3%` |

### 2.2. EWC 2025 Pro Worker Counts by Matchup (`P50 / P75`)

| Matchup | Samples | Pro `Workers @ 05:00` (`P50 / P75`) | Pro `Workers @ 07:00` (`P50 / P75`) | Calibration v2 Matchup Multiplier (`5m / 7m`) |
|---|---:|---|---|---|
| **TvZ** | 34 | `42.0 / 43.0` | `61.0 / 66.0` | `1.00 / 1.00` (Terran base GM `44 / 64`) |
| **TvP** | 24 | `39.0 / 39.8` | `50.0 / 51.0` | `0.93 / 0.87` |
| **TvT** | 8 | `36.5 / 38.2` | `49.5 / 54.2` | `0.89 / 0.86` |
| **ZvT** | 34 | `50.0 / 53.0` | `68.0 / 76.0` | `1.00 / 1.00` (Zerg base GM `53 / 73`) |
| **ZvP** | 31 | `48.0 / 51.0` | `65.0 / 74.0` | `0.96 / 0.96` |
| **ZvZ** | 24 | `42.0 / 48.5` | `54.5 / 61.0` | `0.84 / 0.82` |
| **PvZ** | 31 | `45.0 / 47.0` | `65.0 / 67.0` | `1.00 / 1.00` (Protoss base GM `48 / 66`) |
| **PvT** | 24 | `42.0 / 45.8` | `54.0 / 57.2` | `0.94 / 0.88` |
| **PvP** | 16 | `33.0 / 35.0` | `40.5 / 49.0` | `0.78 / 0.76` |

---

## 3. Mathematical Architecture of Calibration v2

1. **Checkpoint-Anchored 1-Second Supply Reconstruction (`extractor.py` & `parser_adapter.py`):**
   - Tracks 1-second `cap_deltas` (`UnitDoneEvent` for `SupplyDepot/Pylon +8`, `CommandCenter/Nexus +15`, `Hatchery +6`; `UnitBornEvent` for `Overlord +8`; completed provider deaths) and `used_deltas` (`t_birth - train_sec` / warp-in `UnitInitEvent` and `UnitDiedEvent`), re-anchoring at every `PlayerStatsEvent` (`~7.14s`) for **zero cumulative drift**.
   - Separates transparent **`raw_supply_block_sec`** (`sec >= 15`, `used >= cap < 200`, `used < 198`) from **`penalized_supply_block_sec`**:
     - **Opening Grace Window:** Excludes `sec < 75` (`01:15`) and `supply_cap <= 15` (`0s` penalty on 14-Depot / 14-Pylon / 14-Overlord / Extractor Trick).
     - **Max-Supply Exclusion:** Excludes `supply_used >= 198` or `supply_cap >= 200`.
     - **Phase & Proactive-Overlap Weighting:** Weights `01:15–07:00` at `1.15x`, `07:00–15:00` at `0.90x`, `15:00+` at `0.50x`, and applies a `0.45x` discount to brief (`<= 16s`) touches where a supply provider was already under construction before the cap was reached.
2. **Archetype-Aware Macro (`detect_macro_archetype`), Harass Compensation & Low-Income SQ Guard:**
   - Classifies games into `1_base_allin`, `2_base_timing`, or `standard_macro`.
   - `2_base_timing` requires 2 active bases through `~06:55` (no 3rd online before `415s`), controlled 2-base worker saturation (`26–49` T/P, `26–54` Z), **AND crisp spending (`SQ >= 88` and `avg_early_float <= 380`)**, shifting Macro weights to `SQ (38%) + Penalized SB (25%) + Pre-cut Workers (19%) + Early Float (18%)`. Sloppy low-worker games (`SQ < 88` or high float) remain in `standard_macro` and take the full `workers_at_7m` penalty.
   - **Harass Resilience:** Credits `w5_eff = w5_alive + min(10, 0.80 * killed_5m)` and `w7_eff = w7_alive + min(12, 0.70 * killed_7m)` when enemy harass killed workers while production stayed active.
   - **Modern LotV SQ + Low-Income Guard:** Anchors SQ across `[68..116]` (T/P) and `[70..118]` (Z), and dampens `sq_score` when active `< 190`-supply collection rate falls below the archetype's healthy economy floor (plus caps failed 1-base all-ins dragging past `07:30` on `< 28` workers).
3. **Micro Calibration (Lanchester Scaling + Opponent Resistance + Bayesian Sample-Size Shrinkage):**
   - **Lanchester Discount:** When `player_army_before / opponent_army_before > 1.20` and `raw_trade > 1.0`, discounts excess trade above `1.0` by `(1.20 / army_ratio) ** 0.65`.
   - **Opponent Resistance Context:** Scales skill trade modestly (`up to 1.30x`) against verified `205+` Terran-equiv APM & `102+ SQ` opponents (solving zero-sum Pro-vs-Pro `1.1x–1.5x` bloody trades), and discounts excess trade (`down to 0.84x`) against `< 105` equiv-APM opponents.
   - **Bounded Race-Aware APM (`20%`):** Normalizes `Terran 1.00x`, `Protoss 1.07x`, `Zerg 0.82x` against `255` Terran-equiv GM APM, and caps `apm_score <= combat_exec_score + 16` whenever `skill_trade < 0.95`.
   - **Bayesian Sample-Size Damping:** Computes evidence weight $w_{\text{ev}} \in [0.32, 1.00]$ from `total_army_value_traded / 8500`, qualified engagement count (tracked across *all* spatiotemporal clusters in `SnowballAnalysis`, not just top-2 minimap fights), match duration, and pace asymmetry, shrinking thin-sample upper-tail outliers toward the lobby-pace prior $\mu_0$.

---

## 4. Before → After Empirical Comparison (`358` Real Replays)

### 4.1. EWC 2025 Pro Tournament Corpus (`n = 226` All Perspectives & `n = 113` Match Winners)

| Cohort / Metric | BEFORE (v1 Engine) | AFTER (Calibration v2) | Impact |
|---|---|---|---|
| **Pro All — `Penalized SB (s)` (`P50`)** | `57.0s` (`7.6%` of match) | **`29.5s` (`4.2%` of match)** | `-48.2%` false quantized/opening SB removed |
| **Pro All — `Macro Score` (`P25 / P50 / P75`)** | `80.0 / 85.0 / 90.0` | **`90.0 / 93.0 / 96.0`** | Median Pro Macro moves `Diamond 1` → **`Master 1`** |
| **Pro All — Macro Race Parity (`T / Z / P P50`)** | `88.0 / 82.0 / 85.0` (Zerg `-6` bias) | **`93.0 / 93.0 / 93.0`** | **Zero race bias** across Terran, Zerg, Protoss |
| **Pro 2-Base Timing (`n=20`) — `Macro P50 / P75`** | `83.0 / 87.5` (stuck in Diamond) | **`92.5 / 95.0`** | Fake Diamond 1 timing-push ceiling eliminated |
| **Pro All — Macro Master + GM Share** | `37.2%` (`35.0% M + 2.2% GM`) | **`82.3%` (`53.1% M + 29.2% GM`)** | `+45.1` percentage points (`GM` `2.2%` → `29.2%`) |
| **Pro Winners (`n=113`) — `Overall P25 / P50 / P75`** | `86.0 / 88.0 / 92.0` | **`90.0 / 92.0 / 96.0`** | Majority of Pro wins land in **Master 1 – GM** |
| **Pro Winners (`n=113`) — Overall Master + GM** | `55.8%` (`54.0% M + 1.8% GM`) | **`85.0%` (`59.3% M + 25.7% GM`)** | Pro Winner GM rate `1.8%` → **`25.7%`** (`14.3x`) |

### 4.2. Real Player Ladder Corpus (`n = 210`, `APM P50 = 137.2`)

| Cohort / Metric | BEFORE (v1 Engine) | AFTER (Calibration v2) | Impact |
|---|---|---|---|
| **Ladder — `Macro Score` (`P25 / P50 / P75`)** | `66.0 / 73.0 / 81.0` | **`56.0 / 69.0 / 81.8`** | Restores Silver/Gold strictness; unlocks M3+ for crisp macro |
| **Ladder — `Micro Score` (`P25 / P50 / P75 / P90`)** | `42.2 / 72.0 / 85.0 / 92.0` | **`27.2 / 66.0 / 82.0 / 89.1`** | Eliminates thin-sample & stomp inflation |
| **Ladder — `Micro Grandmaster` Count** | `8 / 210` (`3.8%` fake GM) | **`2 / 210` (`1.0%`)** | **`-75%`** false Grandmaster Micro awards |
| **Ladder — `Overall` Tier Distribution** | `S:5.2% G:22.9% P:33.3% D:33.3% M:5.2% GM:0%` | **`B:1.0% S:19.0% G:23.8% P:25.7% D:24.3% M:6.2% GM:0%`** | Realistic bell distribution across Silver–Diamond |

### 4.3. Real Match Case Studies (Before → After)

| Replay & Perspective | Key Telemetry | BEFORE (`Macro / Micro / Overall`) | AFTER (`Macro / Micro / Overall`) | Diagnostic Verification |
|---|---|---|---|---|
| **`Lockdown LE (23)`** · `TLOU (T)` vs `Battery (T)` (`09:33`, Win) | `SQ 98`, `W5/7: 34/41`, `RawSB 12s → PenSB 0s`, `171 vs 85 APM`, `2.5x` trade (`3.5k` value) | `84 (D1)` / `96 (GM)` / `90 (M3)` | **`91 (M2)` / `82 (D2)` / `86 (D1)`** | **Phenomena A & B solved:** `<01:15` 14-Depot grace + `2_base_timing` detected; thin 2-fight vs 85-APM Micro damped from GM to D2. |
| **`Fear and Faith LE (8)`** · `TTeran (T)` vs `TLOU (T)` (`08:53`, Loss) | `62 APM`, failed 1-base all-in (`W5/7: 26/20`), `SQ 89`, `0.42x` trade | `97 (GM)` / `31 (S3)` / `64 (P3)` | **`82 (D2)` / `22 (B1)` / `52 (G2)`** | Eliminates absurd `Macro 97 GM` caused by pre-LotV SQ curve & 1-base worker exemption dragging to 9m. |
| **EWC `Cure (T)`** vs `ShoWTimE (P)` (`10:40`, Win) | Crisp 2-base timing (`W5/7: 40/40`), `SQ 132`, `PenSB 18s`, `297 vs 375 APM`, `1.62x` | `84 (D1)` / `90 (M3)` / `87 (D1)` | **`94 (M1)` / `88 (M3)` / `91 (M2)`** | Pro 2-base 40-SCV timing no longer penalized as failed 3-base macro (`+10` Macro pts). |
| **EWC `Serral (Z)`** vs `HeroMarine (T)` (`10:15`, Win) | `W5/7: 46/65`, `SQ 145`, `RawSB 70s → PenSB 45s` (`w_sec 27.9s`), `354 vs 254 APM`, `1.55x` | `78 (D3)` / `93 (M1)` / `86 (D1)` | **`92 (M2)` / `93 (M1)` / `92 (M2)`** | Zerg opening Overlord grace + proactive-morph discount + LotV ZvT worker curve (`+14` Macro pts). |
| **EWC `Astrea (P)`** vs `HeroMarine (T)` (`09:20`, Win) | `W5/7: 45/62`, `SQ 138`, `PenSB 16s`, `338 vs 299 APM`, `2.65x` (`12.6k` value) | `90 (M3)` / `97 (GM)` / `94 (M1)` | **`96 (GM)` / `98 (GM)` / `97 (GM)`** | Full combat sample against a ~300-APM Pro cleanly reaches Grandmaster across all 3 cards. |
| **EWC `Classic (P)`** vs `Rogue (Z)` (`10:10`, Win) | `W5/7: 47/65`, `SQ 144`, `PenSB 30s`, `318 vs 319 APM`, `2.31x` (`15.8k` value) | `85 (D1)` / `93 (M1)` / `89 (M3)` | **`92 (M2)` / `95 (M1)` / `94 (M1)`** | Realistic LotV Protoss PvZ worker targets lift Macro out of Diamond 1 (`+7` Macro pts). |

---

## 5. Verification & Closed Beta Monitoring Notes

1. **Automated Verification Suite (`80 / 80` Tests Passing):**
   - `uv run python -m ruff check app tests scripts` → `All checks passed!`
   - `uv run python -m pytest -v` → **`80 passed`** (`71` existing regression tests + `9` new parametrized calibration tests in `tests/test_analytics_calibration.py` covering Tests 1–7).
2. **Closed Beta Follow-Up Monitoring Points:**
   - **MMR-vs-Estimated-Rank Correlation:** As Closed Beta players sync Battle.net MMR (`2,000–5,500+`), periodically run `scripts/calibrate_benchmarks.py` on opted-in replays with verified `player.mmr` to check residual drift per matchup (`PvP` and `TvT` currently have smaller Pro sample sizes `n=16` and `n=8`).
   - **Tier 1 (`zephyrus`) Protocol Table Updates:** All Patch `5.0.14+` (`base_build 94137 / 98745`) replays currently parse via Tier 2 (`sc2reader` + our new 1-second tracker supply reconstructor); when `zephyrus_sc2_parser` ships newer `gamedata` tables, Tier 1 already shares `_process_s2protocol_tracker_events` and `reconstruct_supply_blocks_1s` for 100% cross-tier parity.
   - **Late-Game Base-Trade & Static-Defense Sieges:** In `25:00+` split-map TvT / ZvP siege games where combat deaths happen slowly via free units (`Swarm Host` / `Brood Lord` already summon-filtered), monitor `qualified_engagements_count` to ensure slow attrition wars maintain high confidence weights.
