<div align="center">

# TZP.GG — StarCraft II AI Coach, Real-Time Analytics & OP.GG-Style Desktop Companion

**Mổ băng `.SC2Replay` chính xác từng giây · Tách bạch Toán học Định lượng & AI Thị giác Đa phương thức · 100% Warden-Safe**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Python](https://img.shields.io/badge/Python-3.12%20%7C%20FastAPI-3776AB?logo=python&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-18%20%7C%20Vite%20%7C%20ECharts-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22%20%7C%20Express%20%7C%20Socket.io-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Electron](https://img.shields.io/badge/Electron-Desktop%20App-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Go](https://img.shields.io/badge/Go-1.22+%20Local%20Agent-00ADD8?logo=go&logoColor=white)](https://go.dev/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas%20%7C%20Mongoose-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Gemini](https://img.shields.io/badge/Gemini-Multimodal%20AI-8E75B2?logo=googlegemini&logoColor=white)](https://ai.google.dev/)

</div>

---

## Mục lục

1. [Tổng quan Sản phẩm & Giá trị Kinh doanh (Business Overview)](#1-tổng-quan-sản-phẩm--giá-trị-kinh-doanh-business-overview)
2. [Hệ sinh thái Tính năng (GĐ1 → GĐ5)](#2-hệ-sinh-thái-tính-năng-gđ1--gđ5)
3. [Kiến trúc Hệ thống (System Architecture)](#3-kiến-trúc-hệ-thống-system-architecture)
4. [Cấu trúc Monorepo 5 Module](#4-cấu-trúc-monorepo-5-module)
5. [Các Quyết định Kỹ thuật & Bất biến Cốt lõi (Engineering Invariants)](#5-các-quyết-định-kỹ-thuật--bất-biến-cốt-lõi-engineering-invariants)
6. [Danh mục API & Real-Time Socket.io Events](#6-danh-mục-api--real-time-socketio-events)
7. [Hướng dẫn Cài đặt & Khởi chạy Local (Windows / Dev)](#7-hướng-dẫn-cài-đặt--khởi-chạy-local-windows--dev)
8. [Bộ Kiểm thử & Kiểm toán Hồi quy (Verification Suite)](#8-bộ-kiểm-thử--kiểm-toán-hồi-quy-verification-suite)
9. [Bảo mật, Quyền riêng tư & Cam kết 100% Warden-Safe](#9-bảo-mật-quyền-riêng-tư--cam-kết-100-warden-safe)
10. [Định hướng Phát triển (Roadmap)](#10-định-hướng-phát-triển-roadmap)

---

## 1. Tổng quan Sản phẩm & Giá trị Kinh doanh (Business Overview)

### 1.1. Bài toán thị trường (Problem Statement)
StarCraft II là một trong những tựa game Esports RTS có độ phức tạp cao nhất, nơi người chơi thường thua ở phút thứ `08:00` nhưng **nguyên nhân gốc (root cause)** thực sự lại nằm ở một nhịp kẹt Supply hoặc dừng đẻ dân từ phút `01:30`. Các công cụ phân tích truyền thống (SC2ReplayStats, Drop.sc, SpawningTool) đang tồn tại 3 khoảng trống lớn:
- **Quá tải số liệu thô, thiếu lộ trình sửa lỗi:** Chỉ hiển thị hàng chục biểu đồ rời rạc mà không trả lời được *"Tôi nên sửa đúng 1 thói quen nào trong 3 trận tiếp theo?"*.
- **Áp đặt khuôn mẫu Macro cứng nhắc:** Đánh giá thấp người chơi đánh Timing Attack / All-in / Cheese vì so sánh số lượng Worker với chuẩn Macro 3-base.
- **Rào cản thao tác thủ công & ngôn ngữ:** Người chơi phải tự tìm file `.SC2Replay` để tải lên từng trận, ít hỗ trợ tiếng Việt chuyên ngành SC2, và không gắn kết trực tiếp với lịch sử đa server (US / EU / KR) hay trải nghiệm mở xem lại băng trong game.

### 1.2. Giải pháp của TZP.GG (Value Proposition)
**TZP.GG** kết hợp mô hình **Deterministic Analytics Engine (Toán học 100% chính xác)** + **Multimodal AI Coach (Gemini Vision + Structured Output)** + **OP.GG-Style Desktop Companion** để mang lại trải nghiệm huấn luyện khép kín:
1. **Chẩn đoán chuỗi nhân quả (Root-Cause Snowball Analysis):** Truy vết từ lỗi sớm nhất (`F1`, `F2`, `F3`) tới pha giao tranh quyết định (`E1`, `E2`).
2. **Định lượng trình độ tách biệt (`Overall = Avg(Macro, Micro)`):** Chấm điểm độc lập **Macro** (Kinh tế & Sản xuất) và **Micro** (Điều quân & Giao tranh) theo bậc Rank SC2 (`Bronze 3` → `Grandmaster`) mà **không tốn token AI**.
3. **Thị giác 2D Minimap (AI Positioning Critique):** Tự vẽ ảnh chiến thuật 2D cho các pha giao tranh lớn nhất và để Gemini Vision nhận xét trực tiếp góc dàn quân (concave, choke, flank, clumping).
4. **Huấn luyện khích lệ & Theo dõi 3 trận liên tiếp (Constructive Coaching + Next 3 Games Drill):** Luôn ghi nhận **Điểm sáng (Key Strengths)** trước khi góp ý, và khóa đúng 1 bài tập định lượng tự chấm Đạt/Chưa đạt qua 3 trận ladder tiếp theo.
5. **Tự động hóa không ma sát (Zero-Friction Workflow):** Tự phát hiện thư mục Replay (kể cả OneDrive), tự upload ngay sau khi đánh xong, tự đồng bộ đa server Battle.net (`US` / `EU` / `KR`) và cho phép bấm **1 nút mở thẳng băng trận đấu trong StarCraft II**.

### 1.3. Chân dung Người dùng Mục tiêu (Target Personas)

| Nhóm người dùng | Nhu cầu chính | Giá trị nhận được từ TZP.GG |
|---|---|---|
| **Ladder Climber (Bronze → Diamond)** | Muốn biết mình đang yếu Macro hay Micro, cần 1 mục tiêu rõ ràng để leo rank. | Bộ 3 huy hiệu Rank (`Overall / Macro / Micro`), chuỗi lỗi gốc, Active Drill 3 trận, biểu đồ tiến bộ thời gian thực. |
| **Competitive Player (Master / Multi-Race)** | Đánh nhiều chủng tộc (`T / Z / P`) trên nhiều cụm máy chủ (`US / EU / KR`), muốn soi đối thủ trước trận. | Tách biệt MMR & thống kê 3 tộc, chuyển đổi đa server, Live Pre-Game Scouting & Smurf Score. |
| **SC2 Coach 1-1 & Học viên** | Cần review chuỗi 10–20 trận của học viên, thống kê lỗi lặp lại và ghi chú đồng bộ trực tiếp theo mốc giây. | Trang `/coaching` với mã chia sẻ `COACH-XXXXXX`, Top 3 lỗi gốc lặp lại, ghi chú mổ băng real-time Socket.io trên link `/r/:shareId`. |

### 1.4. Mô hình Kinh doanh & Kinh tế Đơn vị (Business Model & Unit Economics)
Kiến trúc của TZP.GG được thiết kế **tối ưu chi phí vận hành (Cost-Engineered)** ngay từ đầu:
- **Freemium / Tiered SaaS (`free` / `pro` / `coach`):**
  - **Free:** Upload & mổ băng `.SC2Replay`, chấm Rank `Overall / Macro / Micro` định lượng (0 token AI), đồng bộ Battle.net đa server, hạn mức AI Coach hằng ngày (`users.quota.dailyAiCount`).
  - **Pro:** Không giới hạn AI Multimodal 2D Minimap, theo dõi tiến bộ dài hạn 50+ trận, đồng bộ tự động hàng loạt qua Desktop App.
  - **Coach:** Không gian quản lý đa học viên 1-1, mã mời Coaching, ghi chú cộng tác real-time và xuất báo cáo chuỗi trận.
- **Tối ưu chi phí hạ tầng (Unit Economics):**
  - **SHA-256 Deduplication:** Nếu 2 người chơi cùng tải lên 1 trận hoặc tải lại cùng file, hệ thống chỉ lưu 1 bản binary và tái sử dụng telemetry/analysis theo khóa `(matchId, perspectivePlayerSlot, locale)` → giảm trùng lặp lưu trữ và chi phí token AI.
  - **Compact Summary Budgeting:** Tầng Python nén toàn bộ dữ liệu replay thành JSON 3 tầng gọn nhẹ trước khi gửi Gemini, kèm cấu hình low-latency thinking (`MINIMAL`) và Post-Validator chống ảo giác.
  - **Zero Redis / BullMQ Overhead:** Sử dụng hàng đợi bất đồng bộ giới hạn đồng thời (`MAX_CONCURRENT_JOBS = 2`) ngay trong tiến trình Node.js kết hợp MongoDB Atlas + Cloudflare R2/Local Disk, tối ưu chi phí vận hành giai đoạn MVP → Growth.

---

## 2. Hệ sinh thái Tính năng (GĐ1 → GĐ5)

| Giai đoạn | Tính năng đã triển khai & kiểm chứng |
|---|---|
| **GĐ1 — Core Parser & Deterministic Engine** | • 3-tier fallback parser (`zephyrus` → `sc2reader` → `s2protocol`) kèm auto-patcher cho các build SC2 mới.<br>• Chuẩn hóa thời gian Faster **`22.4 loops/s`**, làm mượt APM đầu trận, chống báo nhầm Supply Block 14-Depot.<br>• 3-layer deterministic analytics: Nhận diện Archetype (`Macro`, `Timing Attack`, `All-in`, `Cheese`), so sánh Benchmark theo hạng & lối đánh, truy vết Root Faults (`F1..F3`) & Major Engagements (`E1..E2`). |
| **GĐ2 — AI Coach, 3-Way Rank & Interactive Review** | • Tách 3 bậc Rank định lượng **Overall = Avg(Macro, Micro)** (0–100) kèm bộ huy hiệu vector Esports 7 hạng (`Bronze` → `Grandmaster`).<br>• Gemini Structured Output song ngữ **`VI / EN`** theo phong cách khích lệ (`Key Strengths` → `Root Cause Chain` → `Primary Drill`), Post-Validator khóa lệch điểm Verdict `±5` & đồng bộ ngưỡng Drill.<br>• Biểu đồ ECharts liên kết đồng bộ trục thời gian, link chia sẻ độc lập `/r/:shareId` (ACL `public` / `unlisted` / `private`), nút **Phân tích lại (Re-analyze)** và báo cáo `/demo` không cần đăng nhập. |
| **GĐ3 & Bonus — Battle.net Đa Server, 3 Chủng tộc & Desktop App** | • Đăng nhập **Battle.net OAuth2** chính thức (kèm Quick Guest fallback cho dev), tự động quét 3 cụm máy chủ **`US` / `EU` / `KR`** qua Blizzard API.<br>• Tách riêng **MMR, League, Ma trận kèo đấu & Chỉ số Macro đặc thù** cho 3 tộc **`Terran` / `Zerg` / `Protoss`**.<br>• Auto-Claim toàn bộ replay cũ (chuẩn hóa bỏ `[CLAN]` & `#BattleTag`), gộp tài khoản Guest + thiết bị Agent, kéo 25+ trận Ladder gần nhất từ Blizzard Legacy Matches API.<br>• **Live Hub & Smurf Scouting (`/live`, `/scouting`, `/devices`):** Ghép nối mã 6 ký tự cấp Scoped Agent Token (lưu `SHA-256`), soi MMR/Smurf Score ngay màn hình Loading.<br>• **TZP.GG Desktop App (`App/desktop` — Electron + TS)** & **Lightweight Go Agent (`App/agent` — Go + Systray + DPAPI):** Tự theo dõi thư mục Replay (kể cả OneDrive), quét đồng bộ hàng loạt, và **mở trực tiếp `.SC2Replay` trong StarCraft II**. |
| **GĐ4 — AI Vision 2D Minimap & Real-Time Coaching** | • **2D Minimap Engagement Renderer (Pillow 512×512 PNG):** Vẽ tọa độ quân mất (xanh lam vs đỏ cam), vòng tâm giao tranh và `Trade Ratio` cho `E1` / `E2`.<br>• **Gemini Multimodal Positioning Critique:** Gửi trực tiếp ảnh PNG 2D vào Gemini để nhận xét đội hình, góc giao tranh và mẹo tách quân.<br>• **Ghi chú cộng tác Real-Time (`Socket.io`):** Đồng bộ tức thì `note:created` & `note:deleted` giữa người chơi và Coach trên cùng phòng trận đấu.<br>• **Không gian Tiến bộ & Coaching 1-1 (`/coaching`):** Tổng hợp **Top 3 lỗi gốc lặp lại nhiều nhất** qua 10–20 trận, biểu đồ tiến bộ Macro vs Micro & SQ, và mã chia sẻ học viên `COACH-XXXXXX`. |
| **GĐ5 — Landing Page, Học viện SC2 & Chế độ Tự luyện Khách quan** | • **Chống lạm phát điểm (`one_sided_match`):** Tự phát hiện trận chênh lệch trình độ rõ rệt (`opponent APM < 55` hoặc `player_apm >= 2.2 × opp_apm` kèm `trade_ratio >= 2.5`) để hãm trần `micro_score <= 83`, nhắc giữ kỷ luật Macro nền tảng trong prompt Gemini và hiển thị badge khách quan trên Match Detail.<br>• **Modern Esports Landing Page (`/`):** Giao diện Dark Glassmorphism song ngữ `VI`/`EN`, mô phỏng 3 `<Sc2RankBadge />` & chuỗi lỗi gốc, quy trình 3 bước và khối kỹ thuật *Under the Hood* (giữ nguyên trang Upload & Lịch sử tại `/upload`).<br>• **Học viện Nhập môn SC2 & Thư viện B2GM (`/academy`):** 3 tab trực quan (Luật 1v1 & Vòng lặp Macro, 3 chủng tộc T/Z/P + Công trình/Đơn vị quân, Triết lý B2GM kèm **ViBE B2GM 2027** chuẩn Meta mới & **PiG B2GM 2023**).<br>• **Giới thiệu, Credits (`/about`) & OpenGraph Preview:** Câu chuyện tác giả, lời cảm ơn cộng đồng SC2, Footer đồng bộ, Navbar cố định 1 hàng kèm menu `Khám phá ▾`, và endpoint OpenGraph `/api/v1/share/:shareId/og` sẵn sàng cho Discord/Reddit embed. |

---

## 3. Kiến trúc Hệ thống (System Architecture)

```mermaid
flowchart LR
    subgraph Desktop["Client & Desktop Companion (100% Warden-Safe)"]
        SC2["StarCraft II Client\nlocalhost:6119 (/ui, /game)\n& Replays/Multiplayer"]
        Desk["TZP.GG Desktop (Electron + TS)\n& Go Systray Agent (DPAPI)"]
        Web["React 18 + Vite + Tailwind\nApache ECharts + Socket.io Client"]
        SC2 -->|"Poll 1.5s & fs.watch"| Desk
        Desk <-->|"window.tzpDesktop IPC"| Web
        Desk -->|"Open .SC2Replay\n(OS Shell / SC2Switcher)"| SC2
    end

    subgraph Core["Core Backend (Node.js / Express / Socket.io :4000)"]
        API["REST API Gateway\nAuth / Profile / Replays / Coaching / Scouting"]
        Worker["Bounded Async Worker\n(MAX_CONCURRENT_JOBS = 2)"]
        RT["Socket.io Real-Time Hub\n(analysis, profile, live, notes)"]
        Storage["Storage Adapter\n(Cloudflare R2 / Local Disk HMAC)"]
    end

    subgraph Parser["Stateless Parser & Vision Microservice (Python / FastAPI :8001)"]
        Parse["3-Tier Replay Parser\nzephyrus -> sc2reader -> s2protocol"]
        Analytics["3-Layer Deterministic Analytics\nArchetype · Benchmarks · Snowball · 3-Way Rank"]
        Vision["Pillow 2D Minimap Renderer\n(512x512 Tactical PNGs)"]
        Coach["Gemini Multimodal AI Coach\n+ Deterministic Post-Validator"]
        Parse --> Analytics --> Vision --> Coach
    end

    subgraph External["Persistence & Upstream APIs"]
        Mongo[("MongoDB Atlas\nusers · matches · user_matches\nreplay_analyses · coach_notes")]
        Bnet["Blizzard Battle.net OAuth2\n& SC2 Profile / Ladder / Legacy API"]
        Pulse["SC2 Pulse API\n(MMR / Race Teams / Smurf Intel)"]
        Gemini["Google Gemini API\n(Structured Multimodal Output)"]
    end

    Web <-->|"HTTPS REST + WSS"| API
    Web <-->|"Real-Time Events"| RT
    Desk -->|"Scoped Agent Token / JWT"| API
    API --> Mongo
    API --> Storage
    API --> Bnet
    API --> Pulse
    API --> Worker
    Worker <-->|"X-Internal-Secret\n/internal/parse & /internal/coach"| Parse
    Coach --> Gemini
    Worker --> RT
```

---

## 4. Cấu trúc Monorepo 5 Module

```text
TZP.GG/
├── AGENTS.md                        # Hiến pháp kiến trúc & khóa chống hồi quy (Regression Lock)
├── README.md                        # Tài liệu tổng quan Business & Technical
├── .gitignore                       # Chặn .env, node_modules, .venv, uploads, *.exe, *.SC2Replay
│
├── Web/
│   ├── package.json                 # npm workspaces (shared-types, server, client)
│   ├── docker-compose.yml           # Local MongoDB (tùy chọn nếu không dùng MongoDB Atlas)
│   │
│   ├── packages/shared-types/       # [Module 1] Single Source of Truth (TypeScript + Zod DTOs)
│   │   └── src/
│   │       ├── ai-report.schema.ts  # ANALYSIS_SCHEMA_VERSION = "2.0", Rank, PositioningCritique
│   │       ├── profile.schema.ts    # Multi-Region, RaceRanks, ProfileStats, CoachingOverview
│   │       ├── replay.schema.ts     # Match, UserMatch, MinimapAsset, CoachNote, DrillTracker
│   │       ├── scouting.schema.ts   # SC2 Pulse & Smurf Assessment DTOs
│   │       └── socket-events.ts     # Typed ServerToClient & ClientToServer Socket.io contracts
│   │
│   ├── parser-service/              # [Module 2] Python 3.12 / FastAPI / uv Microservice
│   │   ├── app/
│   │   │   ├── main.py              # /health, /internal/parse, /internal/coach
│   │   │   ├── core/                # parser_adapter.py (22.4 loops/s), protocol_patcher.py
│   │   │   ├── analytics/           # pipeline.py, benchmark_loader.py (Macro/Micro/Overall Rank)
│   │   │   ├── vision/              # minimap_renderer.py (Pillow 512x512 2D Engagement PNG)
│   │   │   ├── ai/                  # coach.py (Gemini Multimodal + Post-Validator)
│   │   │   └── schemas/             # Pydantic v2 models
│   │   └── tests/                   # 22 pytest unit & integration tests (incl. 2D Minimap & one_sided_match)
│   │
│   ├── server/                      # [Module 3] Node.js 22 / Express / Mongoose / Socket.io
│   │   ├── src/
│   │   │   ├── config/              # env.ts, db.ts (password-redacted logging)
│   │   │   ├── models/              # User, Match, UserMatch, ReplayAnalysis, CoachNote, AgentPairing
│   │   │   ├── storage/             # storageAdapter.ts (Cloudflare R2 + Local HMAC Disk)
│   │   │   ├── realtime/            # socket.ts (user rooms + match rooms)
│   │   │   └── modules/
│   │   │       ├── auth/            # Battle.net OAuth2, Guest Auth, 6-char Agent Pairing, Scoped Tokens
│   │   │       ├── profile/         # Multi-region/Race sync, Auto-Claim, ProfileStats aggregation
│   │   │       ├── replays/         # Upload dedup, bounded worker, re-analyze, minimap PNG, notes, share
│   │   │       ├── coaching/        # 10–20 match Top-3 recurring faults & COACH-XXXXXX share codes
│   │   │       ├── agent/           # Heartbeat, Live Match State Machine, Dev Simulator
│   │   │       └── scouting/        # SC2 Pulse lookup + Smurf Heuristic Engine
│   │   ├── scripts/audit_profile.ts # Live MongoDB & API verification audit script
│   │   └── tests/                   # 8 Node test runner unit suites
│   │
│   └── client/                      # [Module 4] React 18 / Vite / Tailwind CSS / Apache ECharts
│       └── src/
│           ├── app/                 # AuthContext.tsx (JWT + Battle.net + Desktop token sync)
│           ├── lib/                 # api.ts, socket.ts, desktopBridge.ts, format.ts
│           ├── components/
│           │   ├── Navbar.tsx       # Strict 1-row Esports navbar + "Khám phá" dropdown + Battle.net modal
│           │   ├── Footer.tsx       # Site-wide footer (Warden-Safe + Open-Source Active Dev notice)
│           │   ├── rank/            # Sc2RankBadge.tsx (7-tier custom metallic SVG emblems)
│           │   ├── charts/          # LinkedTelemetryCharts.tsx, ProfileTrendChart.tsx (ResizeObserver)
│           │   └── coach/           # MatchDetailView.tsx (3-Rank cards, 2D Minimap, real-time notes)
│           └── pages/               # Landing, Home(/upload), Profile, Academy, About, Coaching, MatchDetail, LiveHub, Devices, Scouting
│
└── App/                             # [Module 5] Desktop Companion & Background Agent
    ├── desktop/                     # TZP.GG Desktop App (Electron + TypeScript)
    │   └── src/
    │       ├── main.ts              # Esports window + Windows System Tray + IPC handlers
    │       ├── preload.ts           # Secure contextBridge (`window.tzpDesktop`)
    │       ├── sc2Poller.ts         # Warden-safe `localhost:6119` 4-state poller
    │       ├── replayWatcher.ts     # OneDrive/Documents auto-discovery, fs.watch & batch scanner
    │       └── sc2Launcher.ts       # Local/cached `.SC2Replay` direct launcher in StarCraft II
    └── agent/                       # Ultra-lightweight standalone Windows Agent (Go + Systray + DPAPI)
        ├── cmd/tzp-agent/           # System tray app & CLI pairing subcommand
        └── internal/                # auth (Windows DPAPI), sc2api, watcher, uploader, config
```

---

## 5. Các Quyết định Kỹ thuật & Bất biến Cốt lõi (Engineering Invariants)

Toàn bộ các ràng buộc bắt buộc được khóa trong [AGENTS.md](file:///c:/Vscode/TZP.GG/AGENTS.md):

1. **Hằng số thời gian StarCraft II Faster Speed (`22.4 loops/s`):**
   - Mọi mốc thời gian thực đều tính bằng `game_loops / 22.4` (tuyệt đối không dùng `/ 16` hay `event.second` của `sc2reader`) để khớp 100% đồng hồ trong game.
2. **Minh bạch công thức chấm Rank (`Overall = Avg(Macro, Micro)`):**
   - `macro_score` (0–100) tính từ SQ, Supply Block %, tiến độ Worker theo Archetype (nới ngưỡng cho Timing/All-in/Cheese), khoáng tồn đầu trận.
   - `micro_score` (0–100) tính từ `trade_ratio` giao tranh lớn, tỷ lệ bảo toàn quân chủ lực và APM.
   - `overall_score = round((macro_score + micro_score) / 2)`.
   - **Chống lạm phát điểm (`one_sided_match`):** Khi đối thủ `APM < 55` hoặc `player_apm >= 2.2 × opp_apm` đi kèm `trade_ratio >= 2.5`, hệ thống hãm trần `micro_score <= 83` và nhắc tập trung vào Macro nền tảng để đảm bảo độ khách quan khi tự luyện.
   - Post-Validator khóa `aiReport.overall_score` lệch không quá `±5` điểm so với điểm định lượng và ép con số mục tiêu trong `next_games_goal` khớp tuyệt đối với `target_value`.
3. **Tách bạch dữ liệu & An toàn đồng thời (Concurrency Safety):**
   - 3 collection độc lập: `matches` (bất biến theo `replayHash`), `user_matches` (quyền sở hữu, góc nhìn P1/P2 và ACL chia sẻ riêng từng người), `replay_analyses` (unique index `{ matchId, perspectivePlayerSlot, locale }`).
   - Toàn bộ thao tác cập nhật mảng trên `UserModel` (`sc2Profiles`, `recentExternalMatches`, `agentTokens`, `activeDrill`) sử dụng atomic `UserModel.updateOne(..., { $set / $push })` nhằm loại bỏ hoàn toàn Mongoose `VersionError` khi Local Agent heartbeat và Profile Sync chạy song song.
   - Worker hàng đợi giới hạn `MAX_CONCURRENT_JOBS = 2` giúp quét hàng loạt 15+ replay từ ổ cứng không gây quá tải Python `uvicorn` hay timeout Gemini.
4. **Chuẩn hóa danh tính đa nguồn:**
   - Khi Auto-Claim replay và gộp tài khoản Guest, tên nhân vật được chuẩn hóa bằng cách tách tag clan `[CLAN]`/`<CLAN>` và hậu tố BattleTag `#12345` (so khớp không phân biệt hoa thường).
   - Mọi lỗi từ Blizzard API / SC2 Pulse trong `POST /api/v1/profile/sync` đều được trả rõ trong `warnings: string[]` và hiển thị lên giao diện (không nuốt lỗi).

---

## 6. Danh mục API & Real-Time Socket.io Events

### 6.1. REST API Chính (`Web/server` — Prefix `/api/v1`)

| Nhóm | Method & Endpoint | Mô tả |
|---|---|---|
| **Health & Demo** | `GET /health` | Kiểm tra DB/Storage/OAuth + đánh thức song song Python `parser-service` (Dual Cold-Start). |
| | `GET /demo/match?locale=vi\|en` | Trả báo cáo mẫu đầy đủ (không cần đăng nhập/MongoDB). |
| **Auth & Pairing** | `GET /auth/bnet` & `/auth/bnet/callback` | Luồng đăng nhập Battle.net OAuth2 chính thức + quét đa server US/EU/KR + Auto-Claim. |
| | `POST /auth/guest` & `GET /auth/me` | Đăng nhập dùng thử nhanh bằng tên nhân vật SC2 & đọc phiên hiện tại. |
| | `POST /auth/agent/pair-init` & `/pair-confirm` | Tạo mã ghép nối 6 ký tự (TTL 5 phút) → cấp Scoped Agent Token (lưu `SHA-256`). |
| | `GET /auth/agent/devices` & `DELETE /auth/agent/tokens/:tokenId` | Xem trạng thái live của các máy đã ghép nối & thu hồi quyền tức thì. |
| **Profile & Multi-Region** | `GET /profile/stats?range=20&race=ALL&region=ALL` | Tổng hợp KPI, Rank TB (`Overall/Macro/Micro`), Active Drill, Ma trận kèo/bản đồ, chỉ số đặc thù tộc, `trendSeries` & 25 trận gần nhất. |
| | `POST /profile/sync` | Đồng bộ đa server Battle.net (US/EU/KR) + MMR từng tộc + Auto-Claim replay + lịch sử trận Ladder gần nhất (trả rõ `warnings[]`). |
| **Replays & Vision** | `POST /replays/upload-init` & `POST /replays/:id/process` | Khử trùng SHA-256, cấp Presigned PUT URL (R2/Local HMAC) và đẩy job vào worker. |
| | `POST /replays/:id/reanalyze` | Phân tích lại trận cũ theo schema `v2.0` + sinh ảnh 2D Minimap mới nhất. |
| | `GET /replays`, `GET /replays/:id`, `GET /share/:shareId` | Danh sách lịch sử, chi tiết mổ băng, xem link chia sẻ công khai/unlisted. |
| | `GET /share/:shareId/og` *(và `/r/:shareId`)* | Sinh HTML OpenGraph động (`og:title`, `og:description`, `og:image` 2D Minimap) cho Discord/Reddit embed. |
| | `GET /replays/:matchId/minimap/:engagementId` | Trả trực tiếp ảnh chiến thuật 2D PNG (`E1`, `E2`) từ Storage Adapter. |
| | `POST /replays/:id/coach-locale` | Chuyển ngôn ngữ báo cáo AI (`vi` ↔ `en`) không cần parse lại `.SC2Replay`. |
| | `POST /replays/:id/notes` & `DELETE /notes/:noteId` | Thêm/xóa ghi chú theo mốc giây (phát real-time qua Socket.io). |
| **Coaching & Live** | `GET /coaching/overview?range=20&shareCode=...` | Thống kê chuỗi 10–20 trận, Top 3 lỗi gốc lặp lại (chế độ cá nhân & Coach 1-1). |
| | `POST /coaching/share-code` | Tạo / xoay vòng mã mời Coach 1-1 (`COACH-XXXXXX`). |
| | `POST /agent/heartbeat`, `POST /agent/live-match` | Nhận trạng thái live từ Desktop App / Go Agent (`IDLE`, `LOADING`, `IN_GAME_PASSIVE`, `POST_GAME`). |
| | `GET /scouting/search` & `/scouting/character/:id/report` | Tra cứu nhân vật SC2 Pulse & tính điểm nghi vấn Smurf Score. |

### 6.2. Socket.io Real-Time Events

| Event | Hướng | Ý nghĩa |
|---|---|---|
| `room:join_match` / `room:leave_match` | Client → Server | Tham gia/rời phòng trận đấu `userMatch:{id}`. |
| `analysis:progress` / `completed` / `failed` | Server → Client | Cập nhật thanh tiến trình mổ băng theo thời gian thực. |
| `profile:stats_updated` | Server → Client | Đẩy trực tiếp payload thống kê mới nhất lên `/profile` (không cần F5). |
| `note:created` / `note:deleted` | Server → Client | Đồng bộ ghi chú mổ băng tức thì giữa người chơi và Coach. |
| `agent:connection_changed` | Server → Client | Đèn báo trạng thái Local Agent (`ONLINE` / `IDLE` / `LOADING` / `IN_GAME` / `OFFLINE`). |
| `live:scouting` / `live:match_started` | Server → Client | Bật thẻ soi đối thủ ở màn hình Loading; chuyển chế độ im lặng 100% khi vào trận. |

---

## 7. Hướng dẫn Cài đặt & Khởi chạy Local (Windows / Dev)

### 7.1. Yêu cầu môi trường (Prerequisites)
- **Node.js** `>= 20` (khuyến nghị Node 22 LTS)
- **Python** `3.12` & **`uv`** (`pip install uv` hoặc [astral.sh/uv](https://docs.astral.sh/uv/))
- **MongoDB** (MongoDB Atlas URI hoặc `docker compose up -d mongodb` trong `Web/`)
- **Google Gemini API Key** (cho AI Coach & Multimodal 2D Vision)
- *(Tùy chọn)* **Blizzard Battle.net OAuth2 Client ID & Secret** (tạo tại [develop.battle.net](https://develop.battle.net/) với Redirect URI `http://localhost:4000/api/v1/auth/bnet/callback`)
- *(Tùy chọn)* **Go `1.22+`** nếu muốn build thêm binary độc lập `App/agent`

### 7.2. Cấu hình biến môi trường
Sao chép các file mẫu và điền giá trị thật của bạn (tuyệt đối không commit file `.env`):
```powershell
Copy-Item Web\parser-service\.env.example Web\parser-service\.env
Copy-Item Web\server\.env.example Web\server\.env
```
- Trong `Web/parser-service/.env`: điền `GEMINI_API_KEY` và đảm bảo `INTERNAL_API_SECRET` khớp với `Web/server/.env`.
- Trong `Web/server/.env`: điền `MONGODB_URI`, `JWT_SECRET`, `INTERNAL_API_SECRET`, và (tùy chọn) `BNET_CLIENT_ID` / `BNET_CLIENT_SECRET`.

### 7.3. Cài đặt Dependencies & Khởi chạy 3 Dịch vụ Nền

Mở 3 cửa sổ PowerShell riêng biệt:

**Terminal 1 — Python Parser & 2D Vision Service (Port `8001`):**
```powershell
cd C:\Vscode\TZP.GG\Web\parser-service
uv sync
uv run python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```
*(Lưu ý trên Windows: dùng `uv run python -m uvicorn` và không bật `--reload` để tránh treo socket con.)*

**Terminal 2 — Node.js Core Backend + Socket.io (Port `4000`):**
```powershell
cd C:\Vscode\TZP.GG\Web
npm install
npm run build:shared
npm run dev:server
```

**Terminal 3 — React Web Frontend (Port `5173`):**
```powershell
cd C:\Vscode\TZP.GG\Web
npm run dev:client
```
Truy cập Web App tại **`http://localhost:5173`**.

### 7.4. Khởi chạy TZP.GG Desktop App (Chuẩn OP.GG — `App/desktop`)
```powershell
cd C:\Vscode\TZP.GG\App\desktop
npm install
npm start
```
- Cửa sổ **TZP.GG Desktop** tự động mở thẳng trang `/profile`, chạy ngầm **SC2 Live Poller**, theo dõi thư mục Replay (cả `Documents` & `OneDrive`), bật nút **"Quét thư mục Replay trên máy"** và **"Mở xem trong SC2"**. Khi bấm đóng cửa sổ, ứng dụng thu gọn xuống **Windows System Tray**.

### 7.5. *(Tùy chọn)* Build & Chạy Standalone Go Agent (`App/agent`)
```powershell
cd C:\Vscode\TZP.GG\App\agent
.\build\build-windows.ps1
.\dist\tzp-agent-cli.exe pair --code MA_6_KY_TU --server http://localhost:4000
.\dist\tzp-agent.exe
```

---

## 8. Bộ Kiểm thử & Kiểm toán Hồi quy (Verification Suite)

Mọi thay đổi đều phải vượt qua đầy đủ bộ kiểm chứng sau (theo [AGENTS.md](file:///c:/Vscode/TZP.GG/AGENTS.md)):

```powershell
# 1. Python Parser, Analytics & 2D Minimap Vision (22 tests + ruff lint)
cd C:\Vscode\TZP.GG\Web\parser-service
uv run python -m ruff check app tests scripts
uv run python -m pytest -v

# 2. Web Monorepo (shared-types, server, client: typecheck + build + 8 server tests)
cd C:\Vscode\TZP.GG\Web
npm run build:shared
npm run typecheck
npm run build
npm run test:server

# 3. Desktop App (Electron + TypeScript)
cd C:\Vscode\TZP.GG\App\desktop
npm run typecheck
npm run build

# 4. Go Local Agent (4 tests: DPAPI, 4-state poller silence, fsnotify watcher)
cd C:\Vscode\TZP.GG\App\agent
go test -v ./...

# 5. Live MongoDB & API Audit (khi server đang chạy — tổng 34 automated tests toàn repo)
cd C:\Vscode\TZP.GG\Web\server
..\node_modules\.bin\tsx.cmd scripts\audit_profile.ts
```

---

## 9. Bảo mật, Quyền riêng tư & Cam kết 100% Warden-Safe

- **100% Blizzard Warden-Safe:**
  - Chỉ đọc dữ liệu hợp lệ qua StarCraft II Client API chính thức (`http://localhost:6119/ui` & `/game`) và file `.SC2Replay` sau khi trận kết thúc.
  - **Tuyệt đối không** đọc RAM/bộ nhớ tiến trình game, không inject DLL, không vẽ overlay đè lên cửa sổ game.
  - Trong pha `IN_GAME_PASSIVE`, cả Desktop App lẫn Go Agent giữ trạng thái **im lặng tuyệt đối 100%** (không nhắc macro/supply trong lúc thi đấu).
- **Bảo mật Xác thực & Lưu trữ:**
  - Scoped Agent Token chỉ cấp 2 quyền tối thiểu (`agent:scout`, `agent:upload`), chỉ lưu bản băm `SHA-256` trên MongoDB và mã hóa bằng **Windows DPAPI** (`CryptProtectData`) ở máy người dùng.
  - Chặn rò rỉ thông tin nhạy cảm: mật khẩu MongoDB tự động che (`***`) trong log, local storage URL ký bằng HMAC-SHA256 có hạn sử dụng, giao tiếp nội bộ Node ↔ Python xác thực bằng `X-Internal-Secret`.
  - Mỗi người chơi kiểm soát độc lập quyền chia sẻ trận đấu (`public` / `unlisted` / `private`) và quyền tải file `.SC2Replay`.

---

## 10. Định hướng Phát triển (Roadmap)

- [x] **GĐ1:** 3-tier `.SC2Replay` Parser (`22.4 loops/s`), 3-layer Deterministic Analytics & Archetype Detection.
- [x] **GĐ2:** 3-Way Rank Breakdown (`Overall = Avg(Macro, Micro)`), 7-tier Esports SVG Badges, Gemini Bilingual AI Coach + Post-Validator, ECharts Telemetry & Share Links.
- [x] **GĐ3 & Bonus:** Battle.net OAuth2 Multi-Region (`US`/`EU`/`KR`), Per-Race (`T`/`Z`/`P`) MMR & Macro Metrics, Auto-Claim, Live Scouting / Smurf Detection, **TZP.GG Desktop App (Electron)** & **Go Systray Agent**.
- [x] **GĐ4:** Pillow 2D Minimap Tactical Renderer, Gemini Multimodal Positioning Critique, Real-Time Collaborative Notes (`Socket.io`), & 1-1 Coaching Space (`/coaching`).
- [x] **GĐ5:** Chống lạm phát điểm `one_sided_match`, Modern Esports Landing Page (`/`), Học viện Nhập môn SC2 & Thư viện B2GM (`/academy`), Giới thiệu & Credits (`/about`), Navbar 1 hàng kèm menu `Khám phá ▾`, và OpenGraph Share Preview (`/api/v1/share/:shareId/og`).
- [ ] **GĐ6 (Planned):** Đóng gói trình cài đặt `.exe` (`electron-builder`) có auto-update, xuất báo cáo PDF cho Coach 1-1, hỗ trợ phân tích kèo 2v2 / Team Games, và triển khai Production (Vercel / Render / Cloudflare R2).

---

> **Lưu ý trạng thái dự án (Project Status):** **TZP.GG** là một **dự án mã nguồn mở (Open-Source Community Project)** và hiện vẫn **đang trong giai đoạn phát triển tích cực (Active Development / Beta)**. Một số tính năng, công thức chấm điểm và giao diện có thể tiếp tục được tinh chỉnh, nâng cấp dựa trên dữ liệu thực tế và góp ý từ cộng đồng StarCraft II. Mọi đóng góp (Issue / Pull Request / Feedback) đều luôn được hoan nghênh!

<div align="center">

Phát triển bởi **Dang-FSD** · **TZP.GG** — *Play Smarter, Climb Cleaner.*

</div>
