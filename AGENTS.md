# TZP.GG — Architecture Constitution & Regression Lock (`AGENTS.md`)

> **MANDATORY RULE FOR ALL FUTURE EDITS:** Before modifying any file in this workspace, read this document in full. Never delete or break an existing Phase 1–4 feature while implementing a new feature or refactor. After every change, you MUST run the full Verification Suite at the bottom of this file before reporting completion.

---

## 1. Repository Architecture (5 Modules)

| Module | Path | Role & Responsibility |
|---|---|---|
| **Parser & AI Coach** | `Web/parser-service` (Python / FastAPI / `uv`) | 3-tier `.SC2Replay` parser (`zephyrus` → `sc2reader` → `s2protocol`), 3-layer deterministic analytics, Pillow 2D Minimap PNG renderer, Gemini Multimodal Structured Output + Post-Validator. |
| **Shared Contracts** | `Web/packages/shared-types` (TypeScript + Zod) | **Single Source of Truth** for all DTOs, Zod schemas, Socket.io events, `ANALYSIS_SCHEMA_VERSION = "2.0"`, AI Coach report, Profile stats, Minimap assets, and Coaching overview. |
| **Core Backend** | `Web/server` (Node.js / Express / Mongoose / Socket.io) | Battle.net OAuth2 + Guest Auth + Scoped Agent Tokens, MongoDB Atlas persistence, Local/R2 Storage Adapter, bounded in-process worker queue (`MAX_CONCURRENT_JOBS = 2`), real-time Socket.io gateway, SC2 Pulse & Blizzard Legacy API sync. |
| **Web Frontend** | `Web/client` (React / Vite / Tailwind / ECharts) | Dark Esports UI: Landing Page (`/`), Upload & History (`/upload`), Multi-Region & 3-Race Profile (`/profile`), SC2 Academy & B2GM (`/academy`), About & Credits (`/about`), Match Detail & 2D Minimap (`/matches/:id`, `/r/:shareId`, `/demo`), 1-1 Coaching (`/coaching`), Live Hub (`/live`), Devices (`/devices`), Smurf Scouting (`/scouting`). |
| **Desktop Apps** | `App/desktop` (Electron + TS) & `App/agent` (Go + Systray) | OP.GG-style Desktop App embedding `Web/client`, Warden-safe SC2 `localhost:6119` poller, OneDrive/Documents replay watcher + batch scanner, and direct `.SC2Replay` launcher in StarCraft II. |

---

## 2. Non-Negotiable Invariants (NEVER VIOLATE)

1. **StarCraft II Faster Speed Time Constant (`22.4 loops/s`):**
   - Real-time seconds MUST always be computed as `game_loops / 22.4` (NEVER `/ 16` and NEVER `event.second` in `sc2reader`).
   - Early APM spikes at `00:00` must remain smoothed (rolling window / start after `00:20`), and opening 14-Supply Depot in progress must NOT be flagged as `EARLY_SUPPLY_BLOCK`.

2. **Rank & Score Consistency (`Overall = Avg(Macro, Micro)`):**
   - `macro_score` (0–100) and `micro_score` (0–100) MUST be computed independently from Economy/Production vs Combat/Micro metrics.
   - `overall_score = round((macro_score + micro_score) / 2)`.
   - Timing/All-in/Cheese archetypes MUST use relaxed worker targets so aggressive builds are never unfairly penalized.
   - Gemini `aiReport.overall_score` MUST be post-validated & clamped within `±5` points of deterministic `overall_score`, and `primary_drill.next_games_goal` MUST match `primary_drill.target_value`.
   - Bilingual `locale` (`vi` | `en`) MUST be strictly respected on all rank reasons, AI reports, and drill labels.

3. **Data Isolation & Concurrency Safety:**
   - Keep `matches`, `user_matches`, and `replay_analyses` strictly separated (`{ matchId, perspectivePlayerSlot, locale }` unique index). No Redis/BullMQ required.
   - All `UserModel` array updates (`sc2Profiles`, `recentExternalMatches`, `agentTokens`, `activeDrill`) MUST use atomic `UserModel.updateOne(..., { $set / $push })` — NEVER read-modify-`.save()` across async calls (prevents Mongoose `VersionError`).
   - Always check `existing?.metricKey && existing?.title` (not just truthiness of `user.activeDrill`) because Mongoose creates an empty default `{ remainingGames: 3, history: [] }` stub.
   - Keep `analysisWorker.ts` concurrency bounded (`MAX_CONCURRENT_JOBS = 2`) so batch replay scanning never starves `uvicorn` or times out Gemini.

4. **Multi-Region, Per-Race & External API Reliability:**
   - Official Blizzard SC2 Legacy Matches URL is `/sc2/legacy/profile/{regionId}/{realmId}/{profileId}/matches` (NOT `/sc2/profile/.../legacy/matches`).
   - Character name matching during Auto-Claim MUST normalize names by stripping `[CLAN]` / `<CLAN>` tags and `#12345` BattleTag suffixes (case-insensitive).
   - Never silently swallow external API errors in `/api/v1/profile/sync` — always return explicit `warnings: string[]`.
   - When computing `ProfileStats`, always include `deterministicSummary` even if AI text generation is still pending/failed, and sort matches strictly by `playedAt` descending so `trendSeries` is chronological.

5. **100% Warden-Safe Compliance:**
   - NEVER read StarCraft II process memory, inject DLLs, or draw in-game overlays.
   - During `IN_GAME_PASSIVE`, both `App/desktop` and `App/agent` MUST remain 100% silent (zero macro/supply reminders or popups).

6. **Frontend & UI Invariants:**
   - **Navbar:** Must remain strictly on **1 single horizontal row** (`whitespace-nowrap shrink-0`) at `1024px–1366px+` Desktop/Browser widths.
   - **ECharts (`ProfileTrendChart` & `LinkedTelemetryCharts`):** NEVER assume `containerRef.current` exists on initial mount if an empty-state branch skips the ref; always initialize lazily inside the `[series]` effect + attach `ResizeObserver` + sanitize `NaN`/`null`.
   - **No Regression:** Always preserve Battle.net OAuth2 + Guest fallback, Multi-Region (`US`/`EU`/`KR`), 3-Race tabs (`Terran`/`Zerg`/`Protoss`), `Re-analyze` button, 2D Minimap (`E1`/`E2`), real-time Socket.io notes (`note:created` & `note:deleted`), `/coaching`, and Desktop `openReplayInGame` / `scanAndUploadReplays`.

---

## 3. Mandatory Verification Suite (Run Before Completing Any Task)

1. **Python Parser & Vision (`Web/parser-service`):**
   ```powershell
   cd C:\Vscode\TZP.GG\Web\parser-service
   uv run python -m ruff check app tests scripts
   uv run python -m pytest -v
   ```
   *(Never use bare `uv run pytest` or `uvicorn --reload` on Windows to avoid trampoline/zombie-socket issues.)*

2. **Web Monorepo (`Web/`):**
   ```powershell
   cd C:\Vscode\TZP.GG\Web
   npm run build:shared
   npm run typecheck
   npm run build
   npm run test:server
   ```

3. **Desktop App (`App/desktop`) & Go Agent (`App/agent`):**
   ```powershell
   cd C:\Vscode\TZP.GG\App\desktop
   npm run typecheck
   npm run build
   ```

4. **Live MongoDB / API Sanity Check (when backend is running):**
   ```powershell
   cd C:\Vscode\TZP.GG\Web\server
   ..\node_modules\.bin\tsx.cmd scripts\audit_profile.ts
   ```
   Verify: `trendSeries.length > 0`, `activeDrill !== null`, distinct `macro`/`micro` scores matching real `deterministicSummary` averages, and zero `VersionError`.
