# TZP.GG — Kế Hoạch Deploy Full-Stack 0đ, Phân Phối Desktop App & Vận Hành Closed Beta (`CLOSED_BETA_DEPLOY_PLAN.md`)

> **Phạm vi & Triết lý:** Đưa toàn bộ hệ sinh thái **TZP.GG** (`Web/client` + `Web/server` + `Web/parser-service` + `App/desktop`) lên môi trường Production công khai với **chi phí vận hành 0đ/tháng (100% Free-Tier bền vững)**, phục vụ nhóm **5–30 người bạn & người chơi mới tinh** trong giai đoạn Closed Beta nội bộ và thu thập **Zero-to-Hero Case Studies** có số liệu đối chiếu thực chứng trước khi ra mắt cộng đồng rộng rãi.
>
> **Tuân thủ bất biến `AGENTS.md`:** Bảo toàn chuẩn `22.4 loops/s`, `Overall = Avg(Macro, Micro)`, `MAX_CONCURRENT_JOBS = 2`, cập nhật nguyên tử Mongoose (`$set / $push / $inc`), 100% Fair-Play & Warden-Safe (`IN_GAME_PASSIVE` im lặng tuyệt đối), Navbar **1 hàng ngang duy nhất** ở `1024px–1366px+`, và Socket.IO callback `auth: (cb) => cb({ token })`.

---

## PHẦN 1 — KIẾN TRÚC DEPLOY FULL-STACK (TỐI ƯU FREE-TIER 0Đ)

### 1.1. Sơ Đồ Kiến Trúc Triển Khai 3 Dịch Vụ + Kho Lưu Trữ Bền Vững 0đ

```mermaid
flowchart LR
  subgraph Users["Người Test Closed Beta (5-30 bạn bè)"]
    Browser["Trình duyệt Web\n(Windows / macOS / Mobile)"]
    Desktop["TZP.GG Desktop App\n(Windows .exe · :6119 + Watcher)"]
  end

  subgraph Edge["Frontend & Binary CDN (0đ)"]
    Vercel["Vercel Hobby Free\nWeb/client (React + Vite SPA)\nhttps://tzp-gg.vercel.app"]
    GHRelease["GitHub Releases Free\nInstaller + Portable .exe + SHA-256"]
  end

  subgraph Compute["Render Free Tier (750h/tháng · Cùng Region Singapore)"]
    NodeSrv["tzp-server (Node.js + Socket.IO)\nWeb/server · RAM 512MB\nMAX_CONCURRENT_JOBS = 2"]
    PyParser["tzp-parser (Docker Python 3.12 + uv)\nWeb/parser-service · RAM 512MB\nuvicorn --workers 1"]
  end

  subgraph Persistence["Dữ Liệu & Lưu Trữ Bền Vững (0đ)"]
    Atlas["MongoDB Atlas M0 Free\n512MB Storage · Shared Cluster"]
    R2["Cloudflare R2 Free Tier (10GB/tháng)\n.SC2Replay gốc + 2D Minimap PNG\n0đ Egress Bandwidth"]
    Gemini["Google Gemini API\nMultimodal Coach + Quota Guard"]
  end

  Browser -->|"HTTPS SPA"| Vercel
  Browser -->|"REST + WebSocket + Bearer JWT"| NodeSrv
  Browser -->|"Presigned PUT/GET"| R2
  Desktop -->|"Nhúng Web UI"| Vercel
  Desktop -->|"Auto-Upload + Live Scout"| NodeSrv
  Desktop -->|"Check bản mới (GET /releases/latest)"| GHRelease
  NodeSrv -->|"X-Internal-Secret (/internal/parse, /coach)\n+ Cascade Wakeup (/health)"| PyParser
  NodeSrv <-->|"Mongoose"| Atlas
  NodeSrv <-->|"S3 SDK v3"| R2
  PyParser -->|"Budget <= 40s"| Gemini
```

#### So sánh nhanh Render vs. Railway cho cặp `Web/server` + `Web/parser-service`

| Tiêu chí | **Render Free Tier (KHUYÊN DÙNG CHÍNH — 0đ bền vững)** | **Railway Trial (Chỉ phù hợp test ngắn hạn)** |
|---|---|---|
| **Chi phí thực tế** | **0đ/tháng lâu dài** (`750 free instance hours/tháng` — đủ chạy **cả 2 web services** song song trong tháng không tốn tiền). | Chỉ tặng **\$5 credit dùng 1 lần duy nhất** (không còn gói free tái tạo hàng tháng); chạy 2 service sẽ cạn sau ~2–3 tuần. |
| **Độ trễ gọi nội bộ (`server` → `parser`)** | Đặt cả `tzp-server` và `tzp-parser` cùng region **`Singapore (Southeast Asia)`** → gọi qua HTTPS nội bộ cụm chỉ mất `~3–8ms`, gần với người test tại Việt Nam nhất (`~35–55ms` RTT). | Có private network `.railway.internal` (`~1–3ms`), nhưng bị khóa sau khi hết credit dùng thử. |
| **Hành vi Cold Start** | Tự ngủ sau **15 phút** không có request; thức dậy mất **20–45 giây**. Đã có sẵn cơ chế đánh thức kép `wakeParserServiceNonBlocking()` trong repo. | Không ngủ khi còn credit, nhưng dừng hẳn toàn bộ app ngay khi chạm ngưỡng \$5. |
| **WebSocket (Socket.IO) & Timeout HTTP** | Hỗ trợ đầy đủ WebSocket (`wss://`) và giữ kết nối HTTP dài (>100s), không bị cắt giữa chừng như Vercel Serverless (10s). | Hỗ trợ đầy đủ WebSocket và HTTP dài. |
| **Ổ cứng Container** | **Ephemeral (Xóa sạch `./uploads` mỗi lần ngủ/redeploy)** → Bắt buộc bật **Cloudflare R2 Free (10GB, 0đ)** đã tích hợp sẵn trong `storageAdapter.ts`. | Ephemeral nếu không gắn Volume trả phí → vẫn cần Cloudflare R2. |

> **Quyết định Kiến trúc #1 (Tránh bẫy mất file trên Free Tier):** Không dùng `LocalDiskStorageAdapter` (`./uploads`) trên Render vì mỗi lần container ngủ sau 15 phút sẽ xóa sạch file `.SC2Replay` và ảnh `minimaps/*.png` (làm hỏng tính năng tải lại replay, hiển thị bản đồ 2D `E1`/`E2` và re-parse khi đổi ngôn ngữ `vi`/`en` theo `AGENTS.md` Mục 6). Kích hoạt **Cloudflare R2 Free Tier (10 GB miễn phí/tháng, 0đ băng thông tải ra)** bằng đúng bộ code `CloudflareR2StorageAdapter` đã có sẵn trong `Web/server/src/storage/storageAdapter.ts`.

#### Tinh chỉnh kỹ thuật bắt buộc cho 3 dịch vụ

1. **`Web/client` → Vercel (Hobby Free):**
   - Thiết lập **Root Directory = `Web`** trên Vercel Dashboard để tận dụng npm workspaces:
     - **Install Command:** `npm ci`
     - **Build Command:** `npm run build:shared && npm run build --workspace @tzp/client`
     - **Output Directory:** `client/dist`
   - Tạo mới `Web/vercel.json` (hoặc `Web/client/vercel.json`) để xử lý **SPA Fallback** (tránh lỗi `404` khi F5 tại `/academy`, `/profile`, `/download`, `/matches/:id`, `/r/:shareId`) và chuyển hướng riêng Bot mạng xã hội (`Discordbot`, `facebookexternalhit`, `TelegramBot`, `Twitterbot`) ở link `/r/:shareId` về thẳng endpoint OpenGraph của backend:
     ```json
     {
       "rewrites": [
         {
           "source": "/r/:shareId",
           "has": [
             {
               "type": "header",
               "key": "user-agent",
               "value": ".*(Discordbot|facebookexternalhit|Twitterbot|TelegramBot|Slackbot|WhatsApp).*"
             }
           ],
           "destination": "https://tzp-server.onrender.com/api/v1/share/:shareId/og"
         },
         { "source": "/(.*)", "destination": "/index.html" }
       ]
     }
     ```
2. **`Web/server` + `Web/parser-service` → Render (2 Free Web Services tại `Singapore`) + `render.yaml`:**
   - **Khớp chuỗi Timeout 3 tầng (Tránh đứt gãy khi Cold Start + Gemini):**
     - `GEMINI_TOTAL_BUDGET_MS = 40000` (`40s` bên trong `parser-service`) `<` `AbortSignal.timeout(45_000)` của `/internal/coach` `<` `AbortSignal.timeout(60_000)` (+ 1 lần retry) của `/internal/parse` trong `Web/server/src/modules/replays/parserClient.ts`.
     - `MAX_CONCURRENT_JOBS = 2` trong `analysisWorker.ts` giữ nguyên tuyệt đối để khi bạn bè bấm `Scan & Upload` 15 trận cùng lúc không làm tràn `512MB RAM` của container Python miễn phí.
   - **Khóa số worker Python & dọn rác `/tmp`:**
     - Trên Render Free (`512MB RAM`), `/tmp` nằm trên `tmpfs` (ăn trực tiếp vào RAM!). Mọi file tạm `.SC2Replay` sinh ra khi nhận multipart ở `Web/parser-service/app/main.py` bắt buộc nằm trong khối `try ... finally: Path(tmp_path).unlink(missing_ok=True)` ngay sau khi parse xong (0 byte rò rỉ trong `/tmp`), và chạy `uvicorn` với đúng `--workers 1` (tốn ~250–310MB RAM, không bị Linux OOM-killer giết).
3. **Database → MongoDB Atlas (`M0 Free`, 512MB, Region `AWS Singapore ap-southeast-1`):**
   - **Network Access:** Mở `0.0.0.0/0` (vì Render Free dùng dải IP egress động), bảo vệ bằng user/password mạnh ngẫu nhiên 32 ký tự chỉ cấp quyền `readWrite` trên DB `tzp_gg`.
   - **Indexes bắt buộc kiểm tra:**
     - `matches`: `{ replayHash: 1 }` (`unique: true`), `{ playedAt: -1 }`.
     - `user_matches`: `{ userId: 1, matchId: 1 }` (`unique: true`), `{ "share.shareId": 1 }` (`unique: true`), `{ userId: 1, createdAt: -1 }`.
     - `replay_analyses`: `{ matchId: 1, perspectivePlayerSlot: 1, locale: 1 }` (`unique: true` — bất biến Mục 3 `AGENTS.md`).
     - `agent_pairings`: TTL index `{ expiresAt: 1 }` (`expireAfterSeconds: 0`) để tự dọn mã ghép nối quá hạn 5 phút.
   - **Dung lượng & Chính sách giữ dữ liệu (512MB M0 Budget):** File nhị phân `.SC2Replay` (~80–250 KB) và ảnh PNG Minimap (~35–60 KB) đã nằm hoàn toàn trên Cloudflare R2 (`10 GB`). Trong MongoDB chỉ lưu JSON tóm tắt (`~15–25 KB/trận`) → gói M0 Free `512MB` chứa thoải mái **~15.000–20.000 trận phân tích** (dư sức cho toàn bộ giai đoạn Closed Beta & Open Beta đầu).

---

### 1.2. Checklist Rà Soát Cấu Hình Production (Đối Chiếu Trực Tiếp File Thật Trong Repo)

Rà soát mã nguồn thực tế đã phát hiện **7 điểm nghẽn / hardcode `localhost`** bắt buộc xử lý trước khi bấm Deploy:

| # | Hạng mục | File thật trong Repo | Hiện trạng đang gây lỗi khi lên Production | Cách sửa chính xác |
|---|---|---|---|---|
| **1** | **Link OAuth Battle.net dùng đường dẫn tương đối** | `Web/client/src/components/Navbar.tsx` (dòng `341`, `462`) & `Web/client/src/pages/LandingPage.tsx` (dòng `114`, `677`) | Đang viết cứng `href="/api/v1/auth/bnet"`. Ở local chạy được nhờ `vite.config.ts` proxy `/api` → `:4000`, nhưng trên Vercel (`tzp-gg.vercel.app`) bấm vào sẽ bị React Router bắt thành trang **404 NotFound**! | Xuất hàm `getBnetLoginUrl()` từ `Web/client/src/lib/api.ts` trả về `${API_BASE}/api/v1/auth/bnet` và thay thế cả 4 vị trí trên. |
| **2** | **Biến `VITE_SOCKET_URL` chưa được đọc** | `Web/client/src/lib/socket.ts` (dòng `4`) | Hiện chỉ đọc `import.meta.env.VITE_API_URL`, chưa đọc `VITE_SOCKET_URL`, thiếu `Web/client/.env.example`. | Đổi thành `const SOCKET_URL = import.meta.env.VITE_SOCKET_URL \|\| import.meta.env.VITE_API_URL \|\| undefined;`, giữ nguyên `transports: ["websocket", "polling"]` và callback `auth: (cb) => cb({ token })`. Tạo `Web/client/.env.example`. |
| **3** | **CORS chỉ nhận 1 chuỗi `CLIENT_ORIGIN` đơn lẻ & thiếu `trust proxy`** | `Web/server/src/index.ts` (dòng `18–38`), `Web/server/src/realtime/socket.ts` (dòng `24–39`), `Web/server/src/config/env.ts` (dòng `7`) | `origin === env.CLIENT_ORIGIN` chỉ cho phép đúng 1 domain; nếu mở bằng custom domain, Vercel Preview hoặc Desktop Electron sẽ bị chặn CORS. Đồng thời thiếu `app.set("trust proxy", 1)` khiến mọi user sau proxy Render dùng chung 1 `req.ip` nội bộ. | Thêm `app.set("trust proxy", 1)` ngay đầu `index.ts`. Hỗ trợ `CLIENT_ORIGIN` tách dấu phẩy (VD: `https://tzp-gg.vercel.app,https://tzp.gg`) dùng chung hàm `isAllowedOrigin(origin)` cho cả Express CORS lẫn Socket.IO CORS. |
| **4** | **Auth Token / Cookie & OAuth State qua Proxy** | `Web/server/src/modules/auth/authRoutes.ts` (dòng `31`, `358`, `465`) | TZP.GG dùng **Stateless Bearer JWT** trong `localStorage` (miễn nhiễm lỗi chặn Third-Party Cookie giữa `vercel.app` và `onrender.com`!). Tuy nhiên: (a) `oauthStates` chỉ lưu RAM (nếu container Render restart giữa lúc đăng nhập Bnet sẽ báo `INVALID_OAUTH_STATE`); (b) callback dòng `465` trả `?token=<jwt>` trên query string dễ lưu lại trong History. | (a) Song song `oauthStates` Map, ký thêm 1 cookie `tzp_oauth_state` (`HttpOnly; Secure; SameSite=None; Max-Age=300`) hoặc HMAC stateless `state = timestamp.hmac` để không sợ restart container. (b) Đổi redirect về `${primaryClientOrigin}/profile#token=${jwtToken}` (hoặc xóa ngay `?token=` bằng `window.history.replaceState` ngay khi `AuthContext` đọc xong). |
| **5** | **`Dockerfile` Python cố định cổng `8001` & kiểm tra `pillow`** | `Web/parser-service/Dockerfile` (dòng `22`) & `Web/parser-service/pyproject.toml` | `CMD` đang gán cứng `--port 8001` (Render cấp biến `$PORT` động, mặc định `10000`). Ngoài ra `minimap_renderer.py` dùng `PIL` nên cần khai báo tường minh `pillow` trong `pyproject.toml`. | Đổi `CMD` sang `["sh", "-c", "uv run uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8001} --workers 1"]` và xác nhận `pillow>=10.4.0` có mặt trực tiếp trong `pyproject.toml` + `uv.lock`. |
| **6** | **Desktop App gán cứng `localhost:5173` & `127.0.0.1:4000`** | `App/desktop/src/main.ts` (dòng `39–43`, `203`, `236`) | Đọc `process.env.TZP_WEB_URL` lúc runtime. Máy bạn bè tải file `.exe` về không có biến môi trường này nên App mở thẳng vào `http://localhost:5173` (màn hình trắng!) và upload vào `127.0.0.1:4000` (lỗi kết nối!). | Khi `app.isPackaged === true`, mặc định trỏ về Production (`https://tzp-gg.vercel.app` & `https://tzp-server.onrender.com`); khi `app.isPackaged === false` giữ `localhost` cho dev. Đồng thời kiểm tra nơi Web gọi `window.tzpDesktop.setAuthToken(token, serverUrl)` bắt buộc truyền `API_BASE` (`VITE_API_URL`), **không** truyền `window.location.origin` của Vercel! |
| **7** | **CORS cho Cloudflare R2 Presigned `PUT`** | `Web/client/src/lib/api.ts` (dòng `113–131`) & `Web/server/src/storage/storageAdapter.ts` (dòng `119–126`) | Khi bật R2, trình duyệt upload thẳng file `.SC2Replay` từ domain Vercel lên `*.r2.cloudflarestorage.com` bằng `PUT`. Nếu Bucket R2 chưa khai báo CORS, upload trên Web sẽ gãy ở bước Preflight `OPTIONS`. | Dán cấu hình CORS JSON chuẩn vào Cloudflare R2 Bucket Settings (chi tiết ngay bên dưới). |

#### Cấu hình CORS bắt buộc trên Cloudflare R2 Bucket (`tzp-replays-beta`)
```json
[
  {
    "AllowedOrigins": [
      "https://tzp-gg.vercel.app",
      "http://localhost:5173",
      "http://127.0.0.1:5173"
    ],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type", "Content-Length", "*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

#### Cấu hình Battle.net Developer Portal (`https://develop.battle.net/access/clients`)
- **Redirect URIs đăng ký trong Client Battle.net:**
  - Production: `https://tzp-server.onrender.com/api/v1/auth/bnet/callback`
  - Local Dev: `http://localhost:4000/api/v1/auth/bnet/callback`
- *Lưu ý:* Nhờ có sẵn **Quick Guest Login theo tên nhân vật SC2** (`POST /api/v1/auth/guest` trong `authRoutes.ts`) + cơ chế **Auto-Claim & Merge** khi đăng nhập Battle.net sau này, bạn bè mới tải SC2 **vẫn vào dùng ngay 100% tính năng trong 5 giây** kể cả khi họ chưa nhớ mật khẩu web Battle.net!

---

### 1.3. Ma Trận Đầy Đủ Biến Môi Trường (`.env`) Theo Từng Nền Tảng

#### A. Vercel (`Web/client` — Build-time Variables)
| Biến môi trường | Giá trị mẫu Production | Vai trò |
|---|---|---|
| `VITE_API_URL` | `https://tzp-server.onrender.com` | Base URL cho toàn bộ REST API và nút đăng nhập Battle.net (không có dấu `/` cuối). |
| `VITE_SOCKET_URL` | `https://tzp-server.onrender.com` | Endpoint kết nối Socket.IO (`wss://`). |
| `VITE_DESKTOP_DOWNLOAD_URL` | `https://github.com/<owner>/<repo>/releases/latest/download/TZP.GG-Setup-latest.exe` | Link tải trực tiếp dự phòng nếu GitHub Releases API bị giới hạn rate-limit từ IP người dùng. |
| `VITE_GITHUB_REPO` | `<owner>/<repo>` | Dùng cho trang `/download` lấy tag phiên bản, ngày phát hành, dung lượng & SHA-256 mới nhất. |
| `VITE_BETA_FEEDBACK_URL` | `https://discord.gg/<invite>` *(hoặc link Google Form)* | Đích đến của nút **"Báo lỗi / Góp ý"** trên Navbar/Footer. |

#### B. Render Service 1 — `tzp-server` (`Web/server` — Node.js Runtime)
| Biến môi trường | Giá trị mẫu Production | Vai trò |
|---|---|---|
| `NODE_ENV` | `production` | Bật chế độ bảo mật CORS & cookie `Secure`. |
| `PORT` | `10000` *(Render tự cấp)* | Cổng HTTP + Socket.IO lắng nghe. |
| `CLIENT_ORIGIN` | `https://tzp-gg.vercel.app` | Danh sách Origin được phép (hỗ trợ nhiều domain ngăn cách dấu phẩy). |
| `PUBLIC_API_URL` | `https://tzp-server.onrender.com` | Base URL công khai của backend (dùng cho OpenGraph share & fallback URL). |
| `MONGODB_URI` | `mongodb+srv://tzp_prod:<pw>@cluster0.xxx.mongodb.net/tzp_gg?retryWrites=true&w=majority` | Chuỗi kết nối MongoDB Atlas M0 (`ap-southeast-1`). |
| `JWT_SECRET` | `<chuỗi ngẫu nhiên 64 ký tự hex>` | Ký Bearer JWT cho Web & xác thực Socket.IO. |
| `PARSER_SERVICE_URL` | `https://tzp-parser.onrender.com` | URL gọi sang service Python FastAPI cùng region Singapore. |
| `INTERNAL_API_SECRET` | `<chuỗi ngẫu nhiên 48 ký tự — KHỚP 100% với tzp-parser>` | Khóa xác thực header `X-Internal-Secret` giữa Node.js và FastAPI. |
| `R2_ENDPOINT` | `https://<account_id>.r2.cloudflarestorage.com` | Endpoint S3-compatible của Cloudflare R2. |
| `R2_ACCESS_KEY_ID` | `<R2 API Token Access Key>` | Quyền đọc/ghi bucket `tzp-replays-beta`. |
| `R2_SECRET_ACCESS_KEY` | `<R2 API Token Secret Key>` | Secret tương ứng của R2 Token. |
| `R2_BUCKET` | `tzp-replays-beta` | Tên bucket lưu `.SC2Replay` và `minimaps/*.png`. |
| `BNET_REGION` | `us` | Cụm OAuth mặc định (vẫn tự quét đủ hồ sơ `US`/`EU`/`KR`). |
| `BNET_CLIENT_ID` | `<Blizzard Client ID>` | Bật nút đăng nhập Battle.net OAuth2. |
| `BNET_CLIENT_SECRET` | `<Blizzard Client Secret>` | Secret đổi `code` lấy `access_token` Battle.net. |
| `BNET_CALLBACK_URL` | `https://tzp-server.onrender.com/api/v1/auth/bnet/callback` | Khớp 100% với Redirect URI trên Battle.net Portal. |
| `SC2_PULSE_BASE_URL` | `https://sc2pulse.nephest.com/sc2/api` | Đồng bộ MMR, League & Smurf Scouting. |
| `BETA_ACCESS_MODE` | `invite_only` *(đổi sang `open` khi mở rộng)* | Bật hàng rào mã mời Closed Beta (Phần 3). |
| `BETA_INVITE_CODES` | `TZP-FRIEND-2026,SC2VN-BETA,ZERO2HERO` | Danh sách mã mời hợp lệ (không phân biệt hoa/thường). |
| `BETA_DAILY_AI_LIMIT` | `12` | Giới hạn số trận gọi Gemini AI Coach/user/ngày UTC (Deterministic không giới hạn). |

#### C. Render Service 2 — `tzp-parser` (`Web/parser-service` — Docker Runtime)
| Biến môi trường | Giá trị mẫu Production | Vai trò |
|---|---|---|
| `PORT` | `8001` *(hoặc Render `$PORT`)* | Đọc tự động qua `${PORT:-8001}` trong `Dockerfile`. |
| `INTERNAL_API_SECRET` | `<KHỚP 100% với tzp-server>` | Chặn tuyệt đối truy cập trái phép từ bên ngoài vào `/internal/parse` và `/internal/coach`. |
| `GEMINI_API_KEY` | `AIzaSy...` | Khóa gọi Gemini Multimodal Structured Output. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model chính phân tích chiến thuật + ảnh 2D Minimap. |
| `GEMINI_FALLBACK_MODELS` | `gemini-2.5-flash-lite,gemini-2.0-flash` | Chuỗi model dự phòng khi model chính quá tải `429`/`503`. |
| `GEMINI_TOTAL_BUDGET_MS` | `40000` | Ngân sách tổng `< 45000ms` timeout của Node.js. |

#### D. Build Desktop App (`App/desktop` — Build-time Config)
| Hằng số / Biến lúc đóng gói `.exe` | Giá trị Production | Vai trò |
|---|---|---|
| `TZP_PROD_WEB_URL` | `https://tzp-gg.vercel.app` | URL giao diện chính và cửa sổ Loading Popup (`/live?mode=popup`) khi `app.isPackaged === true`. |
| `TZP_PROD_API_URL` | `https://tzp-server.onrender.com` | URL mặc định cho `ReplayUploadQueue`, Batch Scanner và Live Scouting `:6119` khi `app.isPackaged === true`. |
| `TZP_GITHUB_REPO` | `<owner>/<repo>` | Kiểm tra phiên bản mới lúc khởi động Desktop App. |

---

### 1.4. Thiết Kế Trải Nghiệm Đánh Thức Máy Chủ Miễn Phí (`Cold Start UX`)

Trên Render Free Tier, nếu nhóm bạn không ai mở web trong >15 phút, lượt truy cập đầu tiên sẽ mất **~25–40 giây** để cả `tzp-server` lẫn `tzp-parser` thức dậy. Để bạn bè **không bao giờ tưởng web bị treo hay lỗi mạng**, áp dụng cơ chế 3 lớp:

1. **Đánh thức dây chuyền ngay giây thứ 0 (`Cascade Wake-up`):**
   - Ngay khi bất kỳ trang nào của `Web/client` vừa mở (`AuthProvider` mount), frontend gọi ngay `api.pingHealth()` (`GET /api/v1/health`).
   - Như đã có sẵn ở `Web/server/src/index.ts` dòng `145–146`, ngay khoảnh khắc `tzp-server` thức dậy và nhận `/api/v1/health`, nó lập tức bắn `wakeParserServiceNonBlocking()` sang `tzp-parser` để **2 máy chủ thức dậy song song** trong lúc người dùng còn đang đọc trang chủ hoặc chọn file replay!
2. **Thanh trạng thái thông minh sau `2.5 giây` (`ColdStartBanner.tsx`):**
   - Nếu `api.pingHealth()` phản hồi `< 2.5s`: máy chủ đang nóng sẵn → **không hiện bất kỳ thông báo nào** (mượt 100%).
   - Nếu sau `2.5s` `pingHealth()` vẫn đang chờ phản hồi: hiển thị một thanh banner nhỏ, êm dịu dưới Navbar (kèm thanh đếm tiến độ 0 → 35s và thông điệp trung thực):
     - **VI:** *"⚡ Đang đánh thức máy chủ phân tích miễn phí (khoảng 20–35 giây cho lần mở đầu tiên). Trong lúc chờ, bạn có thể xem trước Học viện `/academy` ngay lập tức!"*
     - **EN:** *"⚡ Waking up our free analysis server (~20–35s on first visit). Feel free to browse `/academy` immediately while it warms up!"*
   - Ngay khi `pingHealth()` trả về `{ status: "ok" }`, thanh chuyển sang màu xanh ngọc *"✓ Máy chủ đã sẵn sàng!"* trong `1.8s` rồi tự ẩn mượt mà.
3. **Trang tĩnh hoạt động tức thì `0ms` kể cả khi Backend đang ngủ:**
   - `/`, `/academy`, `/download` được render 100% từ bundle tĩnh trên CDN của Vercel (`0ms` chờ Render). Riêng `/demo` bổ sung bản snapshot JSON dự phòng ngay trên client nếu `GET /api/v1/demo/match` đang chờ Cold Start quá `3s` → người bạn bấm link được gửi qua Discord/Messenger xem được trận mẫu **ngay lập tức không cần đợi server thức dậy**!

---

## PHẦN 2 — ĐÓNG GÓI DESKTOP APP & XÂY DỰNG MỤC `/download` TRÊN WEB

### 2.1. Chiến Lược Đóng Gói `App/desktop` & Phát Hành Qua GitHub Releases (0đ Băng Thông)

Hiện tại `App/desktop/package.json` mới chỉ có `"build": "tsc -p tsconfig.json"` và chưa cài `electron-builder`. Thiết kế cấu hình đóng gói gọn nhẹ, chuẩn Windows 10/11 (x64):

1. **Bổ sung `electron-builder` vào `App/desktop/package.json`:**
   - Cài đặt devDependency: `electron-builder` (`^26.0.0`).
   - Đồng bộ version cho đợt Closed Beta: `"version": "0.1.0-beta.1"` (hoặc `"0.4.1-beta.1"` nối tiếp `0.4.0` hiện tại — thống nhất tag Git `v0.1.0-beta.1` theo quy ước phát hành Beta đầu tiên).
   - Xuất đồng thời **2 định dạng** trong cùng 1 lần build để chiều cả người thích cài chuẩn lẫn người ngại cài phần mềm:
     1. **NSIS Installer (`TZP.GG-Setup-0.1.0-beta.1.exe` + bản copy tên cố định `TZP.GG-Setup-latest.exe`):** Cho phép chọn thư mục cài, tạo shortcut Desktop & Start Menu, gỡ cài đặt sạch trong Control Panel.
     2. **Portable Single-File (`TZP.GG-Portable-0.1.0-beta.1.exe`):** Tải về bấm chạy ngay không cần quyền Admin / không cần cài đặt.
   - Cấu hình `build` đề xuất trong `App/desktop/package.json`:
     ```json
     {
       "scripts": {
         "build": "tsc -p tsconfig.json",
         "dist:win": "npm run build && electron-builder --win nsis portable --x64"
       },
       "build": {
         "appId": "gg.tzp.desktop",
         "productName": "TZP.GG Companion",
         "asar": true,
         "files": ["dist/**/*", "assets/**/*", "package.json"],
         "win": {
           "icon": "assets/icon.ico",
           "target": [
             { "target": "nsis", "arch": ["x64"] },
             { "target": "portable", "arch": ["x64"] }
           ]
         },
         "nsis": {
           "oneClick": false,
           "perMachine": false,
           "allowToChangeInstallationDirectory": true,
           "createDesktopShortcut": true,
           "createStartMenuShortcut": true,
           "artifactName": "TZP.GG-Setup-${version}.${ext}"
         },
         "portable": {
           "artifactName": "TZP.GG-Portable-${version}.${ext}"
         }
       }
     }
     ```
2. **Quy trình phát hành lên GitHub Releases (`v0.1.0-beta.1`) kèm `SHA-256`:**
   - Sau khi chạy `npm run dist:win` tại `App/desktop` (hoặc tự động hóa bằng 1 file `.github/workflows/release-desktop.yml` kích hoạt khi push tag `v*`):
     1. Tạo bản sao tên cố định `TZP.GG-Setup-latest.exe` và `TZP.GG-Portable-latest.exe`.
     2. Sinh bảng băm `SHA256SUMS.txt` (PowerShell: `Get-FileHash dist-release\*.exe -Algorithm SHA256`).
     3. Đăng lên **GitHub Releases** gắn nhãn **Pre-release (`v0.1.0-beta.1`)**.
   - **Lợi ích:** Băng thông tải miễn phí không giới hạn từ CDN GitHub, đồng thời luôn có đường dẫn vĩnh viễn không đổi:
     `https://github.com/<owner>/<repo>/releases/latest/download/TZP.GG-Setup-latest.exe` (hoặc `/releases/download/v0.1.0-beta.1/...`).
3. **Cơ chế Kiểm tra Phiên bản Mới Nhẹ (`Lightweight Update Banner` — Không tốn phí Code Signing / Auto-Updater):**
   - Trong `App/desktop/src/main.ts`, 4 giây sau khi `app.whenReady()` (đặt **ngoài** luồng `LOADING` popup hot-path theo đúng `AGENTS.md` Mục 6), chạy 1 lệnh `fetch("https://api.github.com/repos/<owner>/<repo>/releases?per_page=5", { signal: AbortSignal.timeout(4000) })`.
   - So sánh `tag_name` mới nhất với `app.getVersion()` bằng hàm so sánh semver nhẹ.
   - Nếu có bản mới hơn, đính thêm trường `updateAvailable: { version, htmlUrl, downloadUrl }` vào payload của `tzp:get-status` / `tzp:status-changed`.
   - Thanh `DesktopStatusBar.tsx` sẵn có trên giao diện chỉ việc hiện 1 chip nhỏ màu hổ phách: *"Đã có bản Desktop mới `v0.1.0-beta.2` — Tải cập nhật (1 chạm)"* mở trình duyệt tải file mới (không tự ghi đè ngầm gây lỗi SmartScreen hoặc kẹt tiến trình).

---

### 2.2. Thiết Kế Trang `/download` & Điểm Chạm Trên Landing Page / Navbar

#### Bảo toàn tuyệt đối Bất biến Navbar 1 hàng ngang (`1024px–1366px+`)
- **Trên `Navbar.tsx`:**
  - Gắn huy hiệu siêu gọn `BETA` (`rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black text-amber-300 ring-1 ring-amber-500/30`) ngay sát chữ `TZP.GG` (chỉ tốn `~34px`).
  - Đưa mục **`Tải Desktop App` (`/download`)** lên **vị trí số 1 trên cùng** của menu thả xuống `Khám phá ▾` (`Explore ▾`) kèm icon `Download` nổi bật + xuất hiện trong Mobile Drawer, giúp thanh điều hướng ở màn hình laptop `1024px` và `1366px` giữ nguyên số lượng nút cấp 1, **không bao giờ rớt thành 2 dòng**.
- **Trên `LandingPage.tsx` & `/upload` (`HomePage.tsx`):**
  - Thêm nút phụ gọn gàng *"Tải App Windows (Tự đồng bộ Replay)"* dẫn sang `/download` ở khu vực Hero CTA và trên đầu khung kéo-thả của trang `/upload`.

#### Cấu trúc 4 khối của trang `/download` (`Web/client/src/pages/DownloadPage.tsx`)

1. **Khối 1 — Hero Download Card (Rõ ràng, 1 cú nhấp cho người không rành kỹ thuật):**
   - Tự động gọi nhẹ GitHub Releases API (có cache `sessionStorage` 15 phút + fallback tức thì về `VITE_DESKTOP_DOWNLOAD_URL`) để hiển thị:
     - **Nút chính lớn:** `Tải TZP.GG cho Windows (.exe)` — hiển thị rõ `Phiên bản v0.1.0-beta.1` · `~78 MB` · `Windows 10 / 11 (64-bit)`.
     - **Nút phụ:** `Bản chạy ngay không cần cài (Portable .exe)` + nút `Copy mã kiểm tra SHA-256`.
2. **Khối 2 — Hướng dẫn "3 Bước Bắt Đầu Trong 2 Phút":**
   - **Bước 1 — Mở App & Đăng nhập:** Cài và mở `TZP.GG Companion`, đăng nhập bằng tên nhân vật SC2 (Guest 5 giây) hoặc tài khoản Battle.net trùng với tài khoản trên Web.
   - **Bước 2 — Tự nhận diện thư mục Replay:** App tự động tìm đúng thư mục `Documents\StarCraft II\Accounts\...\Replays\Multiplayer` (hỗ trợ cả máy bật OneDrive).
   - **Bước 3 — Vào SC2 đánh thử 1 trận:** Vào StarCraft II đánh 1 ván *vs A.I.* hoặc *1v1 Unranked* (> 60 giây). Ngay khi bạn gõ `GG` thoát ra màn hình điểm số, báo cáo Macro/Micro Rank + Bản đồ 2D + Bài tập 3 trận sẽ tự động bật sẵn!
3. **Khối 3 — Hộp Minh Bạch Vượt Cảnh Báo Windows SmartScreen & Cam Kết An Toàn 100%:**
   - Trình bày trực quan 2 bước hình ảnh/mũi tên dễ hiểu:
     > **Khi mở file cài đặt lần đầu, Windows có thể hiện bảng màu xanh `"Windows protected your PC"`:**
     > 1. Bấm vào dòng chữ gạch chân **`More info`** *(Thông tin thêm)*.
     > 2. Bấm nút **`Run anyway`** *(Vẫn chạy)*.
   - **Giải thích thẳng thắn & tạo niềm tin tuyệt đối cho bạn bè:**
     - *Vì sao có bảng này?* Chứng chỉ ký số thương mại EV Code Signing của Microsoft có giá \$300–\$500/năm; ở giai đoạn Closed Beta miễn phí 0đ cho bạn bè, bản build chưa mua chữ ký thương mại nên Windows luôn hỏi xác nhận lần đầu.
     - *Cam kết Fair-Play & Warden-Safe 100%:* App **KHÔNG** đọc bộ nhớ StarCraft II, **KHÔNG** can thiệp file game, **KHÔNG** vẽ overlay đè trong trận và giữ im lặng 100% suốt thời gian thi đấu — chỉ đọc API công khai `localhost:6119` của Blizzard lúc màn hình chờ và đọc file `.SC2Replay` sau khi trận đấu đã kết thúc.
     - Đính kèm link xem mã nguồn / Release gốc trên GitHub và lệnh kiểm tra nhanh `certutil -hashfile TZP.GG-Setup-latest.exe SHA256`.
4. **Khối 4 — Kênh Dự Phòng Không Cần Cài App (macOS / Máy Tiệm Net / Muốn Thử Trước):**
   - Nút dẫn thẳng sang `/upload` (*"Dùng macOS hoặc chưa muốn cài App? Kéo-thả trực tiếp file `.SC2Replay` ngay trên trình duyệt"* — đầy đủ 100% tính năng phân tích AI Coach & Bản đồ 2D) và nút `/demo` (*"Chưa cài cả StarCraft II? Xem ngay trận mẫu có sẵn"*).

---

## PHẦN 3 — CƠ CHẾ VẬN HÀNH NỘI BỘ (`CLOSED BETA GUARDRAILS`)

Toàn bộ hàng rào bảo vệ dưới đây được điều khiển hoàn toàn bằng biến môi trường `.env` — khi kết thúc Closed Beta chuyển sang Open Beta chỉ cần đổi `BETA_ACCESS_MODE=open` mà không phải sửa lại kiến trúc.

### 3.1. Chế Độ Kiểm Soát Truy Cập Nội Bộ (`BETA_ACCESS_MODE=invite_only`)

Thiết kế theo nguyên tắc **"Mở tối đa phễu tò mò — Khóa đúng cửa tốn tài nguyên"**:

- **Mở tự do 100% (Không cần đăng nhập, không cần mã mời):**
  - Trang chủ `/`, Trận mẫu `/demo`, toàn bộ Học viện `/academy`, trang tải `/download`, trang giới thiệu `/about`, và các link chia sẻ trận đấu `/r/:shareId` do tester gửi khoe bạn bè!
- **Yêu cầu Mã mời Beta (`Invite Code`) đúng 1 lần duy nhất trên mỗi tài khoản:**
  - Mở rộng nhẹ `UserModel` (`Web/server/src/models/User.ts`) thêm 2 trường tùy chọn (cập nhật bằng `UserModel.updateOne(..., { $set })` nguyên tử):
    - `betaApproved: { type: Boolean, default: false }`
    - `betaInviteCodeUsed: { type: String, default: null }`
  - Khi `env.BETA_ACCESS_MODE === "invite_only"`:
    - Trong hộp thoại Đăng nhập nhanh (`Navbar.tsx`) hoặc ngay lần đầu bấm **Upload Replay / Ghép nối Desktop App** nếu `user.betaApproved === false`, hiển thị ô nhập **`Mã mời Closed Beta`** (hoặc tự điền sẵn từ URL mời bạn bè `https://tzp-gg.vercel.app/?invite=TZP-FRIEND-2026` lưu vào `localStorage.setItem("tzp_invite_code", code)`!).
    - Endpoint nhẹ `POST /api/v1/auth/redeem-invite` (và tích hợp luôn vào `POST /api/v1/auth/guest` + callback OAuth nếu có cookie/header mã mời) đối chiếu với danh sách `BETA_INVITE_CODES` trong `.env`.
    - Hỗ trợ dùng **nhiều mã theo nhóm bạn** (VD: `FRIEND-DISCORD`, `NEWBIE-WAVE1`, `UNI-CLUB`) để tự động gắn nhãn `betaInviteCodeUsed` phục vụ lọc nhóm Case Study ở Phần 4!

### 3.2. Bảo Vệ Hạn Mức Tài Nguyên (`Quota Guard` — Chống Cạn Gemini API)

1. **Giới hạn AI Coach theo User/Ngày (`BETA_DAILY_AI_LIMIT = 12`), Giữ Deterministic Chạy Vô Hạn:**
   - Thêm trường `aiQuotaUsage: { utcDate: String, count: Number }` vào `UserModel`.
   - Trong `Web/server/src/modules/replays/analysisWorker.ts`, trước khi gọi bước 2 (`/internal/coach` tốn Gemini API):
     - **Bước 1 (`/internal/parse` — Deterministic 3-layer + ECharts Telemetry + Pillow 2D Minimap PNG + Chấm điểm Active Drill) LUÔN LUÔN CHẠY 100% KHÔNG GIỚI HẠN** (vì chạy thuần CPU Python, tốn `0đ` token AI!).
     - Trước bước gọi Gemini, thực hiện kiểm tra & tăng nguyên tử theo ngày UTC (`YYYY-MM-DD`):
       - Nếu `count < env.BETA_DAILY_AI_LIMIT`: tăng `count` bằng `UserModel.updateOne` nguyên tử và gọi `/internal/coach` bình thường.
       - Nếu `count >= env.BETA_DAILY_AI_LIMIT` (ví dụ một người bạn quét liền 50 file replay cũ trong máy): giữ trạng thái trận ở `PARSED_READY` kèm cờ `coachSkippedReason: "BETA_DAILY_QUOTA_REACHED"`. Trên giao diện `MatchDetailPage`, toàn bộ Rank Macro/Micro, biểu đồ, lỗi gốc định lượng và Bản đồ 2D vẫn hiện đầy đủ 100%, chỉ khung lời bình AI hiển thị thông báo lịch sự: *"Bạn đã dùng hết 12 lượt Huấn luyện viên AI hôm nay (đặt lại lúc 07:00 sáng giờ VN). Toàn bộ chỉ số Rank, biểu đồ & bản đồ giao tranh 2D vẫn hoạt động không giới hạn!"*
   - *Toán kinh tế Quota:* Với 20 bạn bè test × tối đa 12 trận AI/ngày, lượng gọi Gemini bị khóa trần ở mức hoàn toàn nằm gọn trong hạn mức Free Tier của Google AI Studio (`gemini-2.5-flash` / `flash-lite`), không bao giờ phát sinh hóa đơn bất ngờ.
2. **Rate-Limit bộ nhớ nhẹ theo IP (Zero-Dependency Middleware):**
   - Gắn bộ đếm sliding-window trên RAM cho các route nhạy cảm (dựa trên `req.ip` sau `trust proxy = 1`):
     - `POST /api/v1/auth/*`: tối đa `20 req / 5 phút / IP` (chống dò mã mời Beta hoặc dò mã ghép nối 6 ký tự).
     - `POST /api/v1/replays/upload-init` & `/reanalyze`: tối đa `30 req / 5 phút / IP`.

### 3.3. Kênh Nhận Lỗi & Phản Hồi Nhanh Ngay Trong App/Web

- **Huy hiệu `BETA` + Nút `"Báo lỗi / Góp ý"` luôn trong tầm tay:**
  - Huy hiệu `BETA` cạnh logo trên `Navbar.tsx` (bấm vào mở tooltip giải thích đang ở giai đoạn Closed Beta nội bộ).
  - Nút nổi nhỏ gọn ở góc dưới phải màn hình (ẩn ở chế độ `/live?mode=popup` của Desktop để không vướng popup!) và trong `Footer.tsx`: **`💬 Báo lỗi / Góp ý Beta`**.
  - Khi bấm vào, tự động copy sẵn 1 dòng ngữ cảnh chẩn đoán vào clipboard (hoặc truyền qua query param Google Form / Discord):
    `[TZP Beta v0.1.0-beta.1 | route=/matches/67f... | locale=vi | desktop=true]` → giúp bạn hỏi bạn bè sửa lỗi trong 1 nốt nhạc không cần bắt họ mở F12 Console!

---

## PHẦN 4 — CHƯƠNG TRÌNH "ZERO-TO-HERO CASE STUDY" (GOM TƯ LIỆU NÂNG TRÌNH THẬT)

> **Mục tiêu cốt lõi:** Trước khi đăng bài giới thiệu TZP.GG lên các cộng đồng lớn (Reddit `r/starcraft`, `r/allthingszerg/terran/protoss`, group RTS Việt Nam), thứ thuyết phục nhất không phải là lời quảng cáo tính năng, mà là **3–5 câu chuyện có thật kèm ảnh chụp biểu đồ Before → After của những người bạn bắt đầu từ con số 0 (hoặc kẹt Silver/Gold) nâng chỉ số rõ rệt chỉ sau 14 ngày**.

### 4.1. Kịch Bản Đồng Hành 14 Ngày Với Nhóm 5–15 Bạn Bè / Người Mới Tinh

Chia nhóm bạn test thành 2 tệp tự nhiên để có đủ góc nhìn tư liệu:
- **Nhóm A — "Zero RTS" (3–7 người bạn chưa từng chơi StarCraft II, thường chơi LoL/Valorant/CS2):** Chứng minh `/academy` + `Active Drill` giúp người mới hoàn toàn không bị ngợp.
- **Nhóm B — "Rusty / Casual Bronze–Platinum" (3–8 người đã biết SC2 cơ bản nhưng hay kẹt Supply, bấm `F2`, thua không rõ lý do):** Chứng minh hiệu quả nâng trình leo MMR thực tế.

| Giai đoạn | Thời lượng | Hoạt động cụ thể của Tester | Dữ liệu gom lại cho Case Study |
|---|---|---|---|
| **Chặng 0 — Onboarding & Mốc Xuất Phát (`Baseline`)** | **Ngày 0** (~30–40 phút) | 1. Tải StarCraft II (Free-to-Play trên Battle.net).<br>2. Mở `/academy` làm đúng **Checklist 6 cài đặt Ngày 0** (tắt `Simple Command Card`, bật `Game Timer`, bật `Build Grid`...).<br>3. Cài **TZP.GG Desktop App** từ `/download` và nhập mã mời Beta.<br>4. Đánh **3 trận Baseline đầu tiên** (Nhóm A đánh *vs A.I. Medium/Hard* hoặc *Unranked*; Nhóm B đánh *1v1 Unranked/Ranked*) **chưa đọc lời khuyên vội** để lấy chỉ số tự nhiên lúc đầu. | Hệ thống tự động khóa mốc trung bình **3 trận đầu tiên** (`Baseline Snapshot`): `Workers @ 5m`, `Supply Block < 6m`, `SQ`, `Early Unspent`, `Macro Score & Estimated Rank`. |
| **Chặng 1 — Sửa Từng Thói Quen Một (`Active Drill Loop`)** | **Ngày 1 → Ngày 10** (1–2 trận/ngày, ~25 phút/ngày) | Người chơi **KHÔNG** cố sửa 10 thứ cùng lúc. Mỗi chu kỳ 3 trận chỉ nhìn duy nhất thẻ **`Active Drill`** trên `/profile`:<br>• *Vòng 1 (Ngày 1–3):* Triệt tiêu **Supply Block đầu trận** (`< 20s` trước phút `06:00`).<br>• *Vòng 2 (Ngày 4–7):* Đẻ dân không đứt quãng đạt mốc **`Workers @ 05:00`** (nhờ gán nhà chính vào phím `4`/`5`, bỏ thói quen quên bấm dân).<br>• *Vòng 3 (Ngày 8–10):* Tiêu sạch khoáng/gas (`SQ` & `Early Unspent`), kết hợp bấm chip *"Học cách sửa lỗi này →"* nhảy sang `/academy` mỗi khi gặp thuật ngữ lạ. | Chuỗi lịch sử `activeDrill.history` (số vòng Drill Pass liên tiếp), đường xu hướng `ProfileTrendChart` đi lên theo từng ngày, và các huy chương đạt được. |
| **Chặng 2 — Chốt Mốc Kiểm Chứng (`Checkpoint`)** | **Ngày 11 → Ngày 14** (3 trận cuối đợt) | Chơi **3 trận kiểm chứng cuối đợt** ở cùng chế độ đối kháng (*Unranked / Ranked 1v1* hoặc bậc A.I. cao hơn 2–3 nấc so với Ngày 0) để chốt chỉ số `After`. Mở thẻ **`Beta Progress Snapshot`** trên `/profile`, bật `Ẩn danh BattleTag` nếu muốn, xuất ảnh so sánh + trả lời khảo sát 2 phút. | Thẻ đối chiếu **Before (3 trận đầu) vs. After (3 trận cuối)** + trích dẫn cảm nhận thật của người chơi. |

---

### 4.2. Đặc Tả Tính Năng Kỹ Thuật Siêu Gọn: `Beta Progress Snapshot`

Không cần xây hệ thống analytics nặng nề — tận dụng trực tiếp dữ liệu `deterministicSummary` đã có sẵn trong `replay_analyses` và `user_matches` để thêm 1 endpoint đọc nhẹ + 1 thẻ tổng kết chia sẻ được ngay trên `/profile`:

1. **Endpoint Backend (`GET /api/v1/profile/beta-snapshot?race=ALL&anonymize=false`):**
   - Đặt trong `Web/server/src/modules/profile/profileRoutes.ts` (yêu cầu `requireAuth`, chỉ truy vấn các trận 1v1 hợp lệ có `deterministicSummary`, sắp xếp tăng dần theo `playedAt`).
   - Khi người chơi có **`>= 6` trận đã phân tích** (3 trận đầu làm `baseline`, 3 trận gần nhất làm `current`; nếu có `4–5` trận thì chia nửa đầu vs nửa sau và gắn cờ `preliminary: true`):
   - **Bảng chỉ số đối chiếu trả về (`BetaProgressSnapshotDTO` trong `Web/packages/shared-types`):**

| Chỉ số đối chiếu | Công thức `Before` (TB 3 trận đầu) | Công thức `After` (TB 3 trận gần nhất) | Cách tính `Delta` hiển thị |
|---|---|---|---|
| **`Workers @ 05:00`** | `avg(workers_5m)` | `avg(workers_5m)` | `+9.3 dân (+31%)` *(Xanh lá khi tăng)* |
| **`Supply Block < 06:00 (s)`** | `avg(early_supply_block_sec)` *(hoặc tổng `supply_block_sec` chuẩn hóa theo thời lượng)* | `avg(early_supply_block_sec)` | `-34s (-62%)` *(Xanh lá khi giảm)* |
| **`Spending Quotient (SQ)`** | `avg(sq)` | `avg(sq)` | `+18 điểm SQ` *(Xanh lá khi tăng)* |
| **`Macro Score & Rank ước tính`** | `avg(macro_score)` + `estimatedMacroLeague` | `avg(macro_score)` + `estimatedMacroLeague` | `46 (Silver 1) → 68 (Platinum 2)` |
| **`Chuỗi Active Drill & Huy chương`** | — | Đếm số mục đạt `passed: true` trong `activeDrill.history` + tổng số Badges tốt đạt được ở 3 trận cuối | `Đã vượt qua 3 mục tiêu Drill · 5 Huy chương` |

2. **Giao diện Thẻ Xuất Tư Liệu trên `/profile` (`BetaSnapshotCard.tsx`):**
   - Hiển thị gọn gàng dạng thẻ Esports 2 cột **`3 Trận Đầu Tiên (Ngày 0)` → `3 Trận Gần Nhất`**, nổi bật phần trăm cải thiện màu xanh ngọc.
   - **Nút gạt `Ẩn danh BattleTag` (`Anonymize BattleTag`):** Khi bật, đổi tên thật `HungNguyen#1423` trên thẻ thành **`TZP Beta Tester #A04 · Terran · 14 Days (18 Matches)`** ngay trên giao diện + nút **`Copy Tóm Tắt Markdown / Chụp Thẻ Case Study`** để tester tự bấm gửi cho bạn qua Discord kèm sự đồng ý rõ ràng.

---

### 4.3. Bộ 5 Câu Hỏi Khảo Sát Nhanh Sau 2 Tuần (Điền Trong 90 Giây)

Gửi form ngắn đúng 5 câu ngay khi tester mở thẻ `Beta Progress Snapshot` ở Ngày 14:

1. **(Độ dễ hiểu của `/academy` — Thang 1–5):** Trước khi dùng TZP.GG bạn ở mức nào với StarCraft II, và trang `/academy` (Cài đặt Ngày 0, Macro vs Micro, Khắc chế, Thuật ngữ) có giúp bạn hiểu rõ các con số trong báo cáo trận đấu không? Chỗ nào bạn từng thấy khó hiểu nhất?
2. **(Độ mượt của Desktop App — Thang 1–5):** Quá trình tải, vượt cảnh báo Windows lần đầu và tự động đồng bộ replay sau khi gõ `GG` có trơn tru không? Có trận nào App không tự bắt được hoặc làm phiền bạn lúc đang đánh không?
3. **(Giá trị thực của `Active Drill` 3 trận — Chọn 1 + Giải thích ngắn):** Việc hệ thống chỉ khóa **đúng 1 bài tập duy nhất cho 3 trận tiếp theo** thay vì liệt kê hàng chục lỗi giúp thay đổi thói quen trong trận của bạn như thế nào?
4. **(Khoảnh khắc "Aha!" đắt giá nhất — Câu mở lấy Quote thực chứng):** Hãy kể lại 1 phát hiện cụ thể trong báo cáo TZP.GG (ví dụ lỗi dừng đẻ dân đầu trận, tồn Gas sớm, hay góc giao tranh trên bản đồ 2D) khiến bạn nhận ra *"À, hóa ra trước giờ mình thua vì cái này!"*?
5. **(Xin phép trích dẫn Case Study — Có / Có nhưng ẩn danh BattleTag / Không):** Bạn có đồng ý cho nhóm phát triển TZP.GG sử dụng thẻ đối chiếu tiến bộ `Before → After` và câu chia sẻ trên để giới thiệu dự án tới cộng đồng StarCraft II không?

---

## PHẦN 5 — LỘ TRÌNH THỰC THI CHIA MICRO-TASKS (SẴN SÀNG GIAO AGENT CODE)

### 5.1. Danh Sách 6 Micro-Tasks Độc Lập & Phân Công Model Tối Ưu Quota

| Mã Task | Mục tiêu công việc | Danh sách File cần tạo / sửa | Gợi ý phân công Model |
|---|---|---|---|
| **`DEPLOY-1`** | **Chuẩn hóa Cấu hình Production, CORS đa miền, Proxy, Port Docker & R2/Vercel Files** | • *Sửa:* `Web/server/src/config/env.ts`, `Web/server/src/index.ts` (`trust proxy`, multi-origin CORS), `Web/server/src/realtime/socket.ts`, `Web/server/src/modules/auth/authRoutes.ts` (stateless HMAC OAuth `state` + `#token` fragment handoff)<br>• *Sửa:* `Web/client/src/lib/api.ts` (`getBnetLoginUrl`), `Web/client/src/lib/socket.ts` (`VITE_SOCKET_URL`), `Web/client/src/components/Navbar.tsx`, `Web/client/src/pages/LandingPage.tsx`<br>• *Sửa:* `Web/parser-service/Dockerfile` (`${PORT:-8001} --workers 1`), `Web/parser-service/pyproject.toml` (xác nhận `pillow`)<br>• *Tạo mới:* `Web/vercel.json`, `render.yaml`, `Web/client/.env.example`, cập nhật `Web/server/.env.example` | **Antigravity** *(Chạm trực tiếp vào Auth OAuth, Socket.IO CORS, Proxy & Docker — cần độ chính xác tuyệt đối, 0 regression)* |
| **`DEPLOY-2`** | **Closed Beta Guardrails (`Invite Code` + `Daily Gemini Quota Guard` + IP Rate-Limit)** | • *Sửa:* `Web/packages/shared-types/src/auth.schema.ts` (hoặc DTO user), `Web/server/src/models/User.ts` (`betaApproved`, `betaInviteCodeUsed`, `aiQuotaUsage`)<br>• *Tạo mới:* `Web/server/src/middleware/rateLimit.ts`, `Web/server/src/middleware/betaGuard.ts`<br>• *Sửa:* `Web/server/src/modules/auth/authRoutes.ts` (`POST /redeem-invite`), `Web/server/src/modules/replays/analysisWorker.ts` (khóa trần Gemini `BETA_DAILY_AI_LIMIT`, giữ Deterministic chạy 100%)<br>• *Sửa:* `Web/client/src/components/Navbar.tsx` (ô nhập mã mời + huy hiệu `BETA` siêu gọn giữ 1 hàng ngang) | **Antigravity** *(Liên quan đến atomic Mongoose `$set`/`$inc` và worker queue `analysisWorker.ts` theo bất biến Mục 3 `AGENTS.md`)* |
| **`DEPLOY-3`** | **Trải nghiệm Cold Start UX, Fallback `/demo` Tức Thì & Nút Phản Hồi Beta** | • *Tạo mới:* `Web/client/src/components/ColdStartBanner.tsx`, `Web/client/src/components/BetaFeedbackFab.tsx`<br>• *Sửa:* `Web/client/src/App.tsx` (nhúng banner & nút góp ý, tự ẩn khi `isPopupMode`), `Web/client/src/pages/MatchDetailPage.tsx` (snapshot fallback cho `mode="demo"` khi server đang thức dậy >3s), `Web/client/src/i18n/en.ts` & `vi.ts` | **OpenCode / Model Free** *(Thuần UI Component React + Tailwind + chuỗi song ngữ EN/VI, rủi ro thấp, tiết kiệm tối đa quota)* |
| **`DEPLOY-4`** | **Đóng gói `App/desktop` (`electron-builder`), Production URL Config & Update Banner** | • *Sửa:* `App/desktop/package.json` (thêm `electron-builder` NSIS + Portable `.exe`), `App/desktop/src/main.ts` (`app.isPackaged` trỏ Production URL + check GitHub Releases API 4s sau boot)<br>• *Tạo mới:* `App/desktop/assets/icon.ico` (xuất từ `brand-assets`), `.github/workflows/release-desktop.yml` (build `.exe` + `SHA256SUMS.txt` khi push tag `v*`)<br>• *Sửa:* `Web/client/src/components/DesktopStatusBar.tsx` (hiển thị banner nhắc cập nhật nhẹ) & kiểm tra nơi gọi `setAuthToken(token, API_BASE)` | **Antigravity** (phần `main.ts` & `setAuthToken`) + **OpenCode / Model Free** (phần GitHub Actions workflow & UI `DesktopStatusBar`) |
| **`DEPLOY-5`** | **Xây dựng Trang `/download` Thân Thiện Người Mới & Hướng Dẫn SmartScreen** | • *Tạo mới:* `Web/client/src/pages/DownloadPage.tsx`<br>• *Sửa:* `Web/client/src/App.tsx` (thêm `<Route path="/download" />` lazy-load), `Web/client/src/components/Navbar.tsx` (đưa `/download` lên đầu menu `Explore ▾` + Mobile Drawer, bảo toàn 1 hàng ngang), `Web/client/src/pages/LandingPage.tsx` & `HomePage.tsx` (nút phụ dẫn tới `/download`), `Web/client/src/i18n/en.ts` & `vi.ts` | **OpenCode / Model Free** *(Trang nội dung tĩnh + gọi GitHub Releases API public, cực hợp giao model free theo spec Phần 2.2)* |
| **`DEPLOY-6`** | **Tính năng `Beta Progress Snapshot` (Đối chiếu 3 Trận Đầu vs 3 Trận Cuối + Ẩn Danh)** | • *Sửa:* `Web/packages/shared-types/src/profile.schema.ts` (`BetaProgressSnapshotDTO`), `Web/server/src/modules/profile/profileRoutes.ts` (`GET /api/v1/profile/beta-snapshot`), `Web/client/src/lib/api.ts`<br>• *Tạo mới:* `Web/client/src/components/profile/BetaSnapshotCard.tsx` (thẻ Before → After + toggle `Anonymize BattleTag` + Copy Markdown)<br>• *Sửa:* `Web/client/src/pages/ProfilePage.tsx`, `Web/client/src/i18n/en.ts` & `vi.ts` | **OpenCode / Model Free** (phần UI `BetaSnapshotCard`) + **Antigravity** review nhanh query tổng hợp `deterministicSummary` |

> **Lưu ý kiểm chứng bắt buộc sau mỗi Micro-Task:** Luôn chạy đầy đủ bộ **Mandatory Verification Suite** trong `AGENTS.md` Mục 3 (`ruff` + `pytest`, `build:shared` + `typecheck` + `build` + `test:server`, và `App/desktop` `typecheck` + `build` + `npm test`) trước khi chuyển sang bước tiếp theo.

---

### 5.2. Kịch Bản Smoke Test Cuối Cùng Trên Máy Sạch (Trước Khi Gửi Link Cho Người Bạn Đầu Tiên)

Thực hiện bài kiểm tra đóng vai người dùng thật **100% trên một máy Windows khác (hoặc Windows Sandbox / tài khoản Windows User phụ không cài VS Code, không cài Node.js, không cài Python, không có `localhost`)**:

1. **Bước 1 — Test Cold Start & Phễu Không Đăng Nhập (Trình duyệt ẩn danh):**
   - Mở `https://tzp-gg.vercel.app/?invite=TZP-FRIEND-2026` khi Render đang ở trạng thái ngủ (>15 phút).
   - Xác nhận: Trang chủ `/`, `/academy`, `/download` hiện tức thì `< 1s`; thanh `ColdStartBanner` hiện lịch sự sau `2.5s` và tự tắt khi server thức dậy; bấm F5 cứng tại `/academy` và `/download` **không bị 404**; mở `/demo` xem mượt biểu đồ ECharts và bản đồ giao tranh 2D.
2. **Bước 2 — Test Hàng Rào Beta & Upload Trực Tiếp Trên Web (Cloudflare R2 + Gemini):**
   - Thử upload 1 file `.SC2Replay` khi chưa có mã mời → xác nhận bị chặn lịch sự yêu cầu nhập mã mời.
   - Đăng nhập Guest (hoặc Battle.net OAuth2 — xác nhận redirect về đúng `https://tzp-gg.vercel.app/profile` không dính `localhost`!) kèm mã mời `TZP-FRIEND-2026`.
   - Kéo-thả 1 file `.SC2Replay` trên `/upload`: xác nhận Presigned `PUT` lên Cloudflare R2 thành công (`200 OK`, không lỗi CORS), Socket.IO bắn tiến độ real-time `analysis:progress` → `analysis:telemetry_ready` → `analysis:completed`, ảnh 2D Minimap PNG hiển thị sắc nét và đổi ngôn ngữ `VI ↔ EN` re-parse chuẩn xác.
3. **Bước 3 — Test Trọn Vòng Đời Desktop App Từ Trang `/download`:**
   - Từ trang `/download`, bấm tải `TZP.GG-Setup-latest.exe`, đối chiếu khớp mã `SHA-256`, làm đúng hướng dẫn `More info → Run anyway` trên trang web để kiểm chứng độ dễ hiểu.
   - Mở `TZP.GG Companion`: xác nhận cửa sổ App tải đúng giao diện `https://tzp-gg.vercel.app` (không trắng màn hình), đăng nhập đồng bộ token thành công xuống khay hệ thống (System Tray).
   - Mở StarCraft II đánh 1 trận ngắn (> 90 giây) *vs A.I.*:
     - Lúc `ScreenLoading`: Popup hiện trên đúng màn hình chứa trỏ chuột, không cướp focus cửa sổ game.
     - Trong trận (`IN_GAME_PASSIVE`): **Im lặng tuyệt đối 100%** (0 popup, 0 âm báo, 0 toast).
     - Ngay khi gõ `GG` ra màn hình điểm số (`POST_GAME`): Watcher tự bắt file `.SC2Replay` mới, đẩy lên Cloud, và tự chuyển màn hình chính của App sang báo cáo `/matches/:id` vừa phân tích xong!
4. **Bước 4 — Test Bảo Toàn File Sau Khi Container Render Ngủ Đông:**
   - Đợi >20 phút cho cả `tzp-server` và `tzp-parser` trên Render tự spin-down (hoặc bấm `Manual Restart` trên Render Dashboard để xóa sạch ổ đĩa tạm của container).
   - Mở lại báo cáo trận đấu ở Bước 2 & Bước 3: xác nhận ảnh **2D Minimap PNG vẫn còn nguyên**, nút **Tải Replay / Mở Replay trong SC2** và nút **Đổi ngôn ngữ `VI ↔ EN` / `Re-analyze`** hoạt động hoàn hảo 100% từ Cloudflare R2 + MongoDB Atlas.
   - **Khi cả 4 bước trên đều xanh → Sẵn sàng gửi link kèm mã mời cho 5 người bạn đầu tiên!**


[DONE] DEPLOY-1

[DONE] DEPLOY-3

[DONE] DEPLOY-2

[DONE] DEPLOY-5


[DONE] DEPLOY-4

[DONE] DEPLOY-6
