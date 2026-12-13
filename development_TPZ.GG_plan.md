# TZP.GG — Kiểm toán chuyên sâu → Ý tưởng nâng cấp → Tái cấu trúc (Kế hoạch)

Bản kế hoạch này tổng hợp kết quả đọc trực tiếp **toàn bộ mã nguồn của 5 module** (Python 11 file, shared-types 6 file, server 27 file, client 32 file, desktop 5 file + bridge). Đã tự kiểm chứng lại các lỗi Critical tiêu biểu trước khi đưa vào bảng (ví dụ: `socket.io-client@4.8.4` gọi `auth(cb)` và bỏ qua giá trị trả về; `sc2Poller.ts:175` khóa ở `POST_GAME`; `profileStatsService.ts:205` truy cập `telemetrySeries` đã bị `.select()` loại bỏ).

Mọi thay đổi đều tuân thủ [AGENTS.md](file:///c:/Vscode/TZP.GG/AGENTS.md): `22.4 loops/s`, tách `matches` / `user_matches` / `replay_analyses`, `Overall = Avg(Macro, Micro)`, `one_sided_match`, khóa điểm AI `±5`, `MAX_CONCURRENT_JOBS = 2`, cập nhật `UserModel` nguyên tử, Warden-safe im lặng 100% trong `IN_GAME_PASSIVE`, khóa riêng tư màn hình Loading (chỉ dữ liệu Ladder công khai), Navbar 1 dòng.

---

## User Review Required

> [!IMPORTANT]
> **Quyết định kiến trúc lớn nhất — Cách đồng bộ ngôn ngữ của bản phân tích:** Thay vì copy nguyên `deterministicSummary` từ ngôn ngữ cũ (nguyên nhân gốc của lỗi lệch EN/VI), server sẽ **tải lại file `.SC2Replay` từ Storage và parse lại bằng đúng `locale` đích** (thuần toán học, 0 token, khoảng 0.7–1.5s), rồi mới gọi Gemini. Nếu file replay gốc không còn trong Storage, server mới quay về bản tóm tắt cũ và gắn cờ cảnh báo.

> [!IMPORTANT]
> **Ghi chú `TZP AI COACH` chuyển thành dữ liệu dẫn xuất:** Ghi chú AI sẽ không còn lưu cứng vào collection `coach_notes` nữa mà được sinh ra lúc đọc từ `aiReport.key_timestamps` của **đúng ngôn ngữ đang xem** (ID ổn định `ai-<analysisId>-<i>`). Ghi chú tay của người chơi và coach **giữ nguyên tuyệt đối**. Các bản ghi AI cũ trong DB sẽ bị bỏ qua khi đọc và được dọn dần (không xóa ghi chú tay).

> [!WARNING]
> **Phạm vi rất lớn (~110 lỗi):** Tôi đề xuất triển khai theo **4 đợt**, chạy bộ kiểm chứng sau mỗi đợt để không gây hồi quy. Toàn bộ lỗi Critical / High / Medium sẽ được sửa; các lỗi Low nằm cùng file đang sửa cũng sẽ được vá luôn. Những lỗi Low còn lại (nếu có) sẽ được ghi rõ vào mục "Tech Debt" của `ROADMAP.md`.

---

## Open Questions

> [!IMPORTANT]
> 1. **Vị trí Loading Popup khi dùng nhiều màn hình:** Electron không biết SC2 đang ở màn hình nào nếu không dùng native module. Tôi đề xuất: mặc định chọn màn hình đang chứa con trỏ chuột (lúc chơi chuột luôn nằm trên màn hình game), kèm tùy chọn chọn cố định màn hình trong trang `/devices`. Bro thấy ổn không?
> 2. **Menu di động (< 768px):** Hiện Navbar bị ẩn hoàn toàn dưới 768px và không có nút mở menu. Tôi đề xuất thêm một nút ☰ gọn mở ngăn kéo điều hướng (không ảnh hưởng bất biến 1 dòng ở 1024–1366px). Có thêm không?
> 3. **Link Discord** trong [siteLinks.ts](file:///c:/Vscode/TZP.GG/Web/client/src/config/siteLinks.ts#L11) vẫn là placeholder `your-invite`. Tôi sẽ **tự ẩn nút Discord** khi link còn là placeholder (không sửa giá trị của bro). Nếu bro đã có link mời thật, gửi luôn để tôi điền.

---

## PHA 1 — Bảng Báo Cáo Lỗi

Ký hiệu: **PY** = parser-service · **ST** = shared-types · **SRV** = server · **CLI** = client · **DSK** = desktop. Mức độ: 🔴 Cao (gồm Critical) · 🟠 Trung bình · 🟢 Thấp.

### Lớp 1 — Đồng bộ ngôn ngữ EN/VI & Dữ liệu cache

| Mã | Mức | File & vị trí | Mô tả & nguyên nhân gốc |
|---|---|---|---|
| SRV-L01 | 🔴 | `replayRoutes.ts:234-298` (`generateLocalizedAnalysis`) | Copy nguyên `deterministicSummary` của ngôn ngữ cũ sang bản phân tích ngôn ngữ mới và gửi JSON ngôn ngữ cũ cho Gemini, nên `detection_reasons`, `fault.context`, `positive_highlights`, lý do rank… bị kẹt ở ngôn ngữ cũ và còn rò vào `aiReport`. |
| SRV-L02 | 🔴 | `replayRoutes.ts:648-683, 826-841` | `GET /replays/:id` và `GET /share/:id` gọi dịch lại khi `status !== "COMPLETED"`, kể cả khi worker đang `QUEUED` / `PARSED_READY` / `AI_ANALYZING` → gọi Gemini trùng với `minimapImages: []`, ghi đè làm mất `minimapAssets` và `positioning_critique`, dừng polling quá sớm khi đang "Phân tích lại". |
| SRV-L03 | 🔴 | `replayRoutes.ts:648-663` | Request GET bị chặn đồng bộ tới 45s chờ Gemini; nếu Gemini lỗi/hết quota thì trả **502** thay vì trả bản phân tích đang có. |
| SRV-L04 | 🟠 | `replayRoutes.ts:508-531` | "Phân tích lại" chỉ làm mới 1 ngôn ngữ; bản ngôn ngữ kia vẫn bị coi là `COMPLETED` (cache cũ); không cập nhật `preferredLocale`. |
| SRV-L05 | 🔴 | `analysisWorker.ts:344-359`, `replayRoutes.ts:183-213`, `CoachNote.ts` | Ghi chú `TZP AI COACH` lưu 1 ngôn ngữ, không có trường `locale`; ghép với `key_timestamps` mới theo chỉ số mảng; biến mất khi status ≠ `COMPLETED`; ghi chú AI có `authorName` khác bị coi là ghi chú tay. |
| SRV-L06 | 🟠 | `profileStatsService.ts:184, 544-678` | `activeDrill`, `archetypeBreakdown`, `recentMatches` chọn bản phân tích theo `um.preferredLocale`, bỏ qua `options.locale`; `activeDrill.title/howToPractice` không bao giờ đổi ngôn ngữ. |
| SRV-L07 | 🟠 | `profileSyncService.ts` (10 chỗ), `coachingRoutes.ts:117` | Toàn bộ `warnings` và lỗi coaching viết cứng tiếng Việt, kể cả khi người dùng chọn EN. |
| SRV-L08 | 🟠 | `demoMatchData.ts:204-357`, `index.ts:137`, `replayRoutes.ts:469,609,875` | Dữ liệu `/demo` có nhiều trường chỉ tiếng Anh; ngôn ngữ mặc định của demo lệch nhau giữa các route. |
| PY-L01 | 🟠 | `benchmark_loader.py:671`, `summary.py:135` | `one_sided_reason` chỉ có 1 ngôn ngữ (không có `_vi` / `_en` như các lý do rank khác). |
| PY-L02 | 🟢 | `extractor.py:121-136`, `minimap_renderer.py:275-297` | `location_hint` và chữ trên ảnh 2D Minimap (`lost`, `Key Losses`) luôn là tiếng Anh. |
| CLI-L01 | 🔴 | `MatchDetailPage.tsx:24-48, 124-163` | Đổi ngôn ngữ → `setLoading(true)` gỡ toàn bộ trang (mất cuộn, biểu đồ, ghi chú đang gõ); khi lỗi thì xóa sạch báo cáo bằng ô đỏ dù dữ liệu cũ đang có. |
| CLI-L02 | 🟠 | `MatchDetailView.tsx:244-259` | Nút "Xem báo cáo EN/VI" gọi đồng thời `setLocale` (refetch) và `POST /coach-locale` → 2 request đua nhau trên component đã bị gỡ. |
| CLI-L03 | 🟠 | `HomePage.tsx:53-84` | Khóa cache `upload_list` / `active_drill` không có `locale` và không refetch khi đổi ngôn ngữ. |
| CLI-L04 | 🟠 | `CoachingPage.tsx:58-75`, `api.ts:208` | Không gửi `locale` khi tải tổng quan coaching. |
| CLI-L05 | 🔴 | Nhiều file (xem danh sách) | Chuỗi viết cứng chưa qua i18n: `Sc2RankBadge` (`SCORE`), kết quả `Win/Loss` thô ở header Match Detail, modal chia sẻ (`public/unlisted/private`, `Copy`), chú giải ECharts (`You Workers`, `Opp APM`, `Macro Score`…), tooltip `WIN/LOSS`, bảng `/upload` (`Matchup & Map`, `AI Grade`, bước `QUEUED` thô), `/profile` (`LIVE PRE-GAME SCOUTING`, `Quick Dev`, `Peak`, `US Server`, `G1–G3`, `ALL`, `TIMING ATTACK`, `WR`), `/live` (`scouting.note` thô, `Standard`, trạng thái enum thô), `/devices` (trạng thái enum thô, lỗi tiếng Anh), Landing/About/Scouting (vài chuỗi lỗi + nhãn). Hơn 40 key đã có trong từ điển nhưng bị bỏ qua bởi `isVi ? … : …` nội tuyến. |
| CLI-L06 | 🟢 | `MatchDetailView.tsx:1282` | Hướng dẫn tiếng Việt ghi sai phím tắt replay `D / N` (bản EN đúng là `D / U`). |
| CLI-L07 | 🟢 | `ProfilePage.tsx:1154`, `DevicesPage.tsx:499`, `format.ts` | `toLocaleString()` không truyền locale; giá trị lịch sử drill không có đơn vị / làm tròn. |
| DSK-L01 | 🟠 | `sc2Launcher.ts:62-162`, `main.ts:502` | Lỗi mở replay viết cứng tiếng Việt cho cả người dùng EN; popup ghi cứng `Loading Opponent...`. |
| DSK-L02 | 🟠 | `main.ts:597-609`, `AuthContext.tsx:47-55` | Đồng bộ `tzp_locale` / `tzp_token` sang popup bị nuốt lỗi khi popup chưa tải xong; popup không bao giờ biết người dùng vừa đăng nhập. |

### Lớp 2 — Độ trễ, focus & vòng đời Desktop App

| Mã | Mức | File & vị trí | Mô tả & nguyên nhân gốc |
|---|---|---|---|
| DSK-P01 | 🔴 | `sc2Poller.ts:170-189` | `allEnded` được kiểm tra trước `ScreenLoading` và không yêu cầu `screens.length === 0`. SC2 giữ lại `players` của trận trước (đã có kết quả) ở sảnh → poller **kẹt mãi ở `POST_GAME`**, popup trận thứ 2 không bao giờ bật. |
| DSK-P02 | 🔴 | `sc2Poller.ts:46, 155-163` | Timeout 300ms + chuyển `IDLE` ngay sau **1 lần** lỗi. SC2 hay khựng 0.4–1.5s lúc tải map / giao tranh lớn → popup nháy tắt-bật, và giữa trận bị lật sang `IDLE` làm **mất cơ chế im lặng** (cho phép thông báo / focus giữa trận). |
| DSK-P03 | 🔴 | `main.ts:528-548`, `agentRoutes.ts:318-331` | Hợp đồng bước 2 (đắp MMR) bị gãy: HTTP trả ngay `scoutingReport: null` (~5ms), dữ liệu thật chỉ đi qua Socket.io; main process coi đó là "đã có dữ liệu" và bỏ qua timeout 3s → popup **quay skeleton vô hạn** (đặc biệt khi popup chưa đăng nhập). |
| DSK-P04 | 🔴 | `sc2Poller.ts:200-267`, `agentRoutes.ts:42-46` | Tên có clan từ `:6119` dạng `&lt;CLAN&gt;<sp/>Tên` không được làm sạch → tra SC2 Pulse luôn ra "Unranked"; khi không xác định được bản thân (chưa đăng nhập / barcode) thì fallback `players[1]` → **soi chính mình** trong 50% số trận. |
| DSK-P05 | 🔴 | `sc2Poller.ts:182, 228` | Mở xem bất kỳ `.SC2Replay` nào (`isReplay: true`) cũng bật popup soi đối thủ. |
| DSK-P06 | 🔴 | `main.ts:290, 575-583`, `LiveHubPage.tsx:462-478` | `mainWindow.focus()` sau trận chạy cả khi đang ở sảnh / Loading trận kế → **cướp focus, thu nhỏ SC2**; ngược lại tự mở báo cáo chỉ chạy khi cửa sổ chính đang ở `/live` (mặc định là `/profile` → không bao giờ chạy). |
| DSK-P07 | 🔴 | `main.ts:394-431` | Popup pre-warm không có `did-fail-load` / retry: mở app trước Vite → popup hiển thị trang lỗi Chromium suốt phiên. |
| DSK-P08 | 🟠 | `main.ts:157-179, 496` | `broadcastStatus()` chạy I/O đồng bộ (`existsSync` C:/D:/E:, `readdirSync` hàng nghìn replay) **trước** khi bật popup → phá mục tiêu < 50ms. |
| DSK-P09 | 🟠 | `main.ts:351-382`, `LiveHubPage.tsx:96-297` | Luôn đặt popup ở màn hình chính; `setPosition` lệch DPI; chiều cao 236px cắt mất nội dung ở chế độ AI Practice / tiếng Việt. |
| DSK-P10 | 🟠 | `main.ts:174-179, 417-423, 528-548` | Không có epoch guard: kết quả của request cũ ghi đè đối thủ mới; popup nháy đối thủ trận trước 1–2 khung hình; bấm `×` xong vẫn tự bật lại trong cùng màn Loading. |
| DSK-P11 | 🟠 | `main.ts`, `package.json` | Không có `requestSingleInstanceLock()` (mở lại app = 2 poller, upload trùng); không có `setAppUserModelId()` (Windows chặn toast khi đóng gói). |
| DSK-P12 | 🟠 | `sc2Poller.ts:102-110` | Exception trong `tick()`/`onTransition` làm vòng lặp poll chết vĩnh viễn. |
| DSK-P13 | 🟠 | `AuthContext.tsx:66` | Soi đối thủ luôn dùng region của profile đầu tiên → bỏ sót đối thủ EU/KR. |

### Lớp 3 — Edge-case Parser & thuật toán chấm điểm

| Mã | Mức | File & vị trí | Mô tả & nguyên nhân gốc |
|---|---|---|---|
| PY-E01 | 🔴 | `parser_adapter.py:295-306, 774-775` | `zephyrus` ném `ReplayParseError("NOT_1V1")` với trận vs AI (chỉ đếm người), và `parse_sc2_replay` **ném lại ngay** thay vì thử `sc2reader` → trận vs AI có thể không parse được dù tier 2 đã hỗ trợ. |
| PY-E02 | 🔴 | `snowball_tracer.py:291, 334` | `trade_ratio = o_lost / max(1, p_lost)`: khi mình mất 0 quân → tỷ lệ 1200x–1500x, thổi phồng điểm Micro, kích hoạt `one_sided_match` sai và hiển thị "đổi quân 1500x". |
| PY-E03 | 🟠 | `benchmark_loader.py:286-287` | Đối thủ AFK / thoát ngay (`APM = 0`) bị bỏ qua hoàn toàn trong `detect_one_sided_match` → trận "thắng free" vẫn được chấm Micro cao. |
| PY-E04 | 🟠 | `parser_adapter.py:342` | Tier `zephyrus` lấy APM timeline thô, không khử gai `< 00:20` (vi phạm bất biến #1, chỉ tier 2 có làm mượt). |
| PY-E05 | 🟠 | `coach.py:398-412` | Lỗi `ClientError` 429 (hết quota) / 404 (model không tồn tại) ném lỗi luôn thay vì thử model dự phòng kế tiếp. |
| PY-E06 | 🟠 | `main.py:237` | `/internal/coach` gán cứng `death_points_count=1` → nhận xét dự phòng ghi "1 vị trí quân bị hạ". |
| PY-E07 | 🟠 | `main.py:119` | `async def` nhưng chạy parse/Pillow/Gemini đồng bộ → chặn event loop của uvicorn (health check và job thứ 2 bị treo). |
| PY-E08 | 🟢 | `test_*.py` | Chưa có test cho: trận ngắn sát 60s, `Tie`, timeline rỗng, `p_lost = 0`, đối thủ `APM = 0`, fallback NOT_1V1. |
| SRV-E01 | 🔴 | `profileStatsService.ts:106-118, 192-207` | `.select("-telemetrySeries")` nhưng nhánh dự phòng vẫn đọc `m.telemetrySeries.supplyBlockIntervals`; thiếu `?.` sau `pillar_scores` → **HTTP 500** khi có trận chưa có tóm tắt. |
| SRV-E02 | 🟠 | `parserClient.ts:325` vs `config.py`/`coach.py` | Node hủy ở 45s trong khi Python còn retry 30s × nhiều model → Python tiếp tục đốt token ở nền. |

### Lớp 4 — Race condition, rò rỉ bộ nhớ & nuốt lỗi

| Mã | Mức | File & vị trí | Mô tả & nguyên nhân gốc |
|---|---|---|---|
| CLI-R01 | 🔴 | `socket.ts:13` | `auth: () => ({ token })` — socket.io-client v4.8.4 gọi `auth(cb)` và bỏ qua giá trị trả về → **gói CONNECT không bao giờ được gửi, toàn bộ real-time chết** (`/upload` kẹt 30% QUEUED, ghi chú real-time không chạy). |
| CLI-R02 | 🔴 | `MatchDetailView.tsx:101-136`, `AuthContext.tsx:107` | `room:join_match` chỉ gửi 1 lần, không join lại khi reconnect → mất `note:created` / `note:deleted`. |
| CLI-R03 | 🔴 | `HomePage.tsx:90-151` | Lắng nghe mọi sự kiện `analysis:*` của user không lọc → batch scan / Desktop upload nền làm khóa ô upload và **tự điều hướng** sang trận khác. |
| CLI-R04 | 🔴 | `HomePage.tsx:190-209`, `replayWatcher.ts:154-200` | Gửi cứng `perspectiveSlot: 1` → nếu đối thủ đã upload cùng file, người chơi slot 2 bị đưa thẳng vào báo cáo góc nhìn của đối thủ. |
| CLI-R05 | 🔴 | `swrCache.ts`, `AuthContext.tsx`, `ProfilePage.tsx:128-173` | Cache SWR không bao giờ bị xóa khi đăng xuất / đổi tài khoản (rò dữ liệu tài khoản A sang B); khóa cache khi nhận socket thiếu `locale` (ghi vào khóa chết). |
| CLI-R06 | 🔴 | `AuthContext.tsx:115` | `getMe().catch(() => removeItem("tzp_token"))` xóa token khi **bất kỳ** lỗi mạng / 502 nào xảy ra, không chỉ 401. |
| CLI-R07 | 🟠 | `MatchDetailView.tsx:119-214` | 2 listener `analysis:completed` chạy song song khi "Phân tích lại"; vòng poll không có giới hạn thời gian. |
| CLI-R08 | 🟠 | ~10 handler | `try/finally` không `catch` (đăng nhập Guest, lưu/xóa ghi chú, đổi chế độ chia sẻ, thu hồi thiết bị, clipboard…) → lỗi im lặng, unhandled rejection; `catch {}` biến lỗi thành trạng thái rỗng giả. |
| CLI-R09 | 🟢 | Nhiều trang | `setTimeout` của toast không bị hủy khi unmount / toast mới. |
| SRV-R01 | 🔴 | `analysisWorker.ts:158, 218, 396-403` | Khi Phase 1 đổi slot `1 → 2`, nhánh `catch` lại đánh dấu FAILED cho slot 1 → bản phân tích slot 2 **kẹt mãi ở `PARSED_READY`**. |
| SRV-R02 | 🔴 | `analysisWorker.ts:124, 344-359` | Khóa `inFlightJobs` theo `matchId:slot:locale` → job VI và EN cùng `userMatch` chạy song song `deleteMany` + `insertMany` → ghi chú AI nhân bản trộn 2 ngôn ngữ. |
| SRV-R03 | 🔴 | `authRoutes.ts:439-543`, `analysisWorker.ts:67-93, 341` | Vi phạm bất biến #3: `user.agentTokens.push + save()`, revoke bằng `save()`, `updateUserDrillTracker` đọc-sửa-ghi khi 2 job hoàn tất cùng lúc (mất tiến độ drill), giữ `analysisDoc` qua lời gọi 10–45s rồi `save()`. Một mã ghép nối có thể cấp nhiều token. |
| SRV-R04 | 🔴 | `replayRoutes.ts:342-375` + 5 chỗ upsert, `profileSyncService.ts:216-234` | `findOne → create` không nguyên tử và upsert không bắt `E11000` → HTTP 500 khi batch upload / sync đồng thời. |
| SRV-R05 | 🔴 | `accessPolicy.ts:33-36`, `replayRoutes.ts:74-77` | Hàng đợi trong RAM mất khi restart; trận `QUEUED/PARSING/AI_ANALYZING` mồ côi không bao giờ được coi là "stale" → không upload lại được, không hiện nút Phân tích lại. |
| SRV-R06 | 🔴 | `profileSyncService.ts:109-112, 208-270` | Mỗi lần sync tải **toàn bộ** `matches` (kèm `telemetrySeries`) và toàn bộ user Guest vào RAM, rồi query N+1. |
| SRV-R07 | 🟠 | `authRoutes.ts:309-326` | `fetch` tới Battle.net OAuth không có timeout → callback treo vô hạn. |
| SRV-R08 | 🟠 | `agentRoutes.ts:21`, `authRoutes.ts:27` | `liveMatchEpochs`, `oauthStates` phình vô hạn trong RAM. |
| SRV-R09 | 🟠 | `scoutingService.ts`, `profileSyncService.ts:560` | Không gộp request trùng khi cache miss (cạn token bucket); sync gọi SC2 Pulse bỏ qua bucket + cache; chọn `teams[0]` thay vì mùa mới nhất. |
| SRV-R10 | 🟠 | ~15 chỗ | `catch {}` / `.catch(() => {})` im lặng: lỗi Blizzard/SC2 Pulse không vào `warnings` (vi phạm bất biến #4), lỗi chuyển FAILED, lỗi lưu drill, JWT hết hạn trên socket (rơi vào ẩn danh), lỗi I/O storage trả 404. |

### Lớp 5 — Hợp đồng dữ liệu chéo & bảo mật

| Mã | Mức | File & vị trí | Mô tả & nguyên nhân gốc |
|---|---|---|---|
| SRV-C01 | 🔴 | `authRoutes.ts:298-306` | `state` của OAuth2 không bao giờ được kiểm tra (thiếu/sai/hết hạn vẫn cho qua) → lỗ hổng CSRF đăng nhập. |
| SRV-C02 | 🔴 | `authRoutes.ts:129`, `profileSyncService.ts:464, 650, 844` | `characterId` của SC2 Pulse được lưu như `profileId` Blizzard → có thể kéo lịch sử trận / MMR của **người khác** hoặc spam 404. |
| SRV-C03 | 🔴 | `socket.ts:59-65`, `replayRoutes.ts:985-1013` | `room:join_match` và endpoint ảnh minimap không kiểm tra quyền → lộ ghi chú / ảnh của trận `private`. |
| SRV-C04 | 🔴 | `Match.ts:88`, `MatchDetailView.tsx:69-92, 385` | Trận đang xử lý có `players: []` (vi phạm `.length(2)`) → `targetPlayer.result` crash **trắng toàn app** (không có ErrorBoundary). |
| SRV-C05 | 🟠 | `replayRoutes.ts:1086-1093`, `authRoutes.ts:207,238` | Trả stub mặc định `{ remainingGames: 3, history: [] }` thay vì `null` cho `activeDrill` (vi phạm bất biến #3). |
| SRV-C06 | 🟠 | `replayRoutes.ts:713-751` | `POST /coach-locale` trả 2 dạng response khác nhau (raw Mongoose doc vs DTO). |
| SRV-C07 | 🟠 | `ReplayAnalysis.ts:57-61`, `replayRoutes.ts:156` | `tokenUsage` rỗng serialize thành `{}` thay vì `null` (sai schema); version mặc định lệch (`0.3.0` / `v2.0`). |
| SRV-C08 | 🟠 | `storageAdapter.ts:69-74`, `index.ts:74-104` | So chữ ký HMAC có thể ném `RangeError` + làm yếu so sánh; `filename` chưa làm sạch trong `Content-Disposition`; `gzipSync` chặn event loop. |
| SRV-C09 | 🟠 | `replayRoutes.ts` (~10 route) | Thiếu `isValidObjectId` → `CastError` thành HTTP 500 (kể cả khi xóa ghi chú AI ID tổng hợp). |
| SRV-C10 | 🟠 | `coachingRoutes.ts:139-175`, `replayRoutes.ts:549-603`, `agentRoutes.ts:290-368` | Coaching tính trên tập trận khác với `/profile`; danh sách replay sắp theo `createdAt` thay vì `playedAt`; Desktop live state không lưu DB → `/profile` luôn báo `OFFLINE`. |
| ST-C01 | 🟠 | `ai-report.schema.ts:145-162`, `socket-events.ts:61-72` | Thiếu `one_sided_reason_vi/_en`, thiếu `enrichState` trong `LiveScoutingPayload`, thiếu `locale` trong `analysis:completed` dùng cho dịch nền. |
| CLI-C01 | 🟠 | `analysisWorker.ts:291`, `MatchDetailView.tsx:1139` | `imageUrl` minimap là đường dẫn tương đối → vỡ ảnh khi client chạy khác origin với API. |
| DSK-C01 | 🔴 | `sc2Launcher.ts:111-128` | Tên file cache tải về không chứa hash (`TZP_TvZ_Map.SC2Replay`) và không kiểm hash → mở **nhầm trận** trong SC2. |
| DSK-C02 | 🟠 | `preload.ts:37-49`, `main.ts:310-333` | Hàm hủy đăng ký trả về `ipcRenderer` qua contextBridge; cửa sổ chính không chặn điều hướng ra domain ngoài (lộ `window.tzpDesktop`). |
| DSK-C03 | 🟠 | `main.ts:85-96, 655` | Ghi config không nguyên tử (hỏng file = mất token + thư mục tự chọn); `scan-and-upload` không chuẩn hóa URL API. |

### Lớp 6 — File replay đang ghi dở, UI/UX, responsive & cấu hình

| Mã | Mức | File & vị trí | Mô tả & nguyên nhân gốc |
|---|---|---|---|
| DSK-W01 | 🔴 | `replayWatcher.ts:95-99, 264-303`, `main.ts:278-304` | Chỉ so `size` 2 lần; SC2 vá header MPQ tại byte 0 mà không đổi size → có thể đọc file chưa hoàn tất (hash sai, file hỏng). `seenMtime` được ghi **trước** khi upload xong → lỗi `EBUSY` làm **mất vĩnh viễn** replay vừa đánh; không có retry. |
| DSK-W02 | 🔴 | `replayWatcher.ts:264-280` | `fs.watch` không có `on("error")` → đổi tên / xóa / mất quyền thư mục OneDrive làm **crash main process**. |
| DSK-W03 | 🔴 | `replayWatcher.ts:32-133`, `main.ts:649-664` | Không có khóa "đang upload" chung giữa watcher và batch scan; junction `Documents → OneDrive\Documents` và khác hoa/thường đường dẫn → 2 watcher cùng 1 thư mục → upload trùng. |
| DSK-W04 | 🟠 | `sc2Launcher.ts:88-106` | Tìm replay cục bộ bằng cách hash tới 300 file → ép OneDrive tải về hàng loạt file chỉ-trên-cloud, treo IPC. |
| DSK-W05 | 🟠 | `main.ts:279-303` | Upload thất bại / chưa đăng nhập lúc hết trận → bỏ qua im lặng, không có hàng đợi gửi lại. |
| CLI-U01 | 🔴 | `Navbar.tsx:84-96, 209-344` | Bản VI cần ~1026px cho 1 hàng → tràn/chồng chữ ở cửa sổ 1024px (có thanh cuộn) và vùng 768–1024px; dưới 768px không có menu. |
| CLI-U02 | 🔴 | `LinkedTelemetryCharts.tsx:110-148` | Vi phạm bất biến #6: không có `ResizeObserver`, không lọc `NaN/null`, không `disconnect` nhóm sync, tooltip không `confine`. |
| CLI-U03 | 🔴 | `ProfileTrendChart.tsx:72-94` | Tooltip HTML chèn thẳng `mapName` chưa escape → **XSS** từ tên map custom; callback nội tuyến làm biểu đồ vẽ lại + reset animation mỗi lần cha render (mỗi phím gõ ở `/coaching`). |
| CLI-U04 | 🟠 | `ScoutingPage.tsx:70-110` | Biểu đồ MMR thiếu `ResizeObserver`, lọc `NaN`, `confine`. |
| CLI-U05 | 🟠 | `CoachingPage.tsx:413-455` | Chế độ coach: bấm điểm biểu đồ điều hướng tới trận của học viên → lỗi 404. |
| CLI-U06 | 🟠 | `Navbar.tsx:355-361` | Nút Battle.net trong modal không chặn khi OAuth chưa cấu hình. |
| CLI-U07 | 🟠 | `siteLinks.ts:11`, `Footer.tsx`, `AboutPage.tsx` | Link Discord placeholder hiển thị công khai (link chết). |
| CLI-U08 | 🟢 | `App.tsx:54-68`, `AboutPage.tsx:97-101` | Không cuộn lên đầu khi đổi trang; không có route 404; link `#contact` không cuộn lại nếu đã ở đó. |
| CLI-U09 | 🟠 | `MatchDetailView.tsx:322-330, 1318` | Nút xóa ghi chú hiện cả trên trang chia sẻ chỉ-đọc; lỗi xóa bị nuốt. |
| CLI-U10 | 🟠 | `MatchDetailPage.tsx` | Nút "Mở xem trong SC2" / "Mở thư mục" chưa gắn ở trang chi tiết trận (chỉ có ở `/profile`). |

---

## PHA 2 — 5 ý tưởng nâng cấp

### Nhóm A — Quick Wins (code ngay ở Pha 3)

**A1. Bộ bảo vệ file replay "Write-Stability Guard" + hàng đợi gửi lại** (`App/desktop`)
- Chỉ xử lý file khi `size` + `mtime` đứng yên qua 2 lần kiểm tra cách nhau 1.5s, mở được với quyền độc quyền (SC2 đã đóng handle), và 4 byte đầu đúng chữ ký MPQ (`MPQ\x1B`).
- Chỉ ghi "đã xử lý" **sau khi upload thành công**; lỗi `EBUSY` / mạng / chưa đăng nhập → đưa vào hàng đợi bền vững (lưu trong config), thử lại theo nhịp 2s → 5s → 15s → khi đăng nhập lại.
- Khóa "đang upload" dùng chung cho watcher + quét hàng loạt; chuẩn hóa `realpath` + chữ thường để chống trùng junction OneDrive.
- Tray hiển thị `⏳ 2 replay đang chờ gửi` khi có hàng đợi.

**A2. Thẻ "Phiên cày hôm nay" (Session Recap)** (`server` + `client` + tray Desktop)
- Phiên = chuỗi trận liên tiếp cách nhau < 2 giờ tính từ trận mới nhất.
- Hiển thị: số trận, W–L, chuỗi phong độ, điểm Macro / Micro / Overall trung bình của phiên so với baseline 20 trận (`+Δ` / `-Δ`), trận hay nhất phiên (bấm để mở), số lần đạt bài tập Drill, số huy chương kiếm được.
- Đặt ở đầu `/profile`, cập nhật real-time qua `profile:stats_updated`; tray Desktop hiện dòng tóm tắt `Hôm nay: 3W – 1L · Macro +4`.

**A3. Huy chương sau trận (Post-Game Badges)** (`parser-service` → `shared-types` → `client`)
- Python tính **thuần toán học** một danh sách mã huy chương (chỉ lưu mã, nhãn do i18n của client dịch → không bao giờ lệch ngôn ngữ):
  - `CLEAN_SUPPLY` — 0 pha kẹt Supply thật trước 06:00 và tổng kẹt Supply < 2%.
  - `WORKER_ENGINE` — số dân phút 05:00 đạt mục tiêu (đã nới ngưỡng cho Timing/All-in/Cheese).
  - `ZERO_FLOAT` — tồn khoáng đầu trận dưới mục tiêu và SQ đạt mục tiêu.
  - `TRADE_MASTER` — có pha giao tranh lớn (≥ 1500 tài nguyên) với tỷ lệ đổi quân ≥ 1.5x.
  - `DRILL_PASSED` — (server gắn thêm) đạt bài tập trọng tâm trong trận này.
- Hiển thị hàng huy chương ở Match Detail + toast sau trận (chỉ khi đã ra khỏi trận, tuân thủ im lặng `IN_GAME_PASSIVE`); `one_sided_match` thì không trao `TRADE_MASTER` để giữ khách quan.

### Nhóm B — Big Features (ghi vào `ROADMAP.md`)

**B1. "Bóng ma phong độ đỉnh" (Personal Best Ghost Overlay):** Vẽ chồng đường cong dân/quân/tiền tồn của **trận tốt nhất của chính bạn** cùng kèo đấu lên biểu đồ ECharts của trận hiện tại, kèm mốc lệch lớn nhất ("chậm hơn bản tốt nhất 6 dân ở 04:30").

**B2. Theo dõi độ ổn định build order & bản đồ nhiệt thói quen (chỉ dữ liệu của chính bạn):** So sánh mốc nhà/mỏ của các trận cùng lối đánh để chấm "độ ổn định build", và heatmap thời điểm các lỗi gốc lặp lại (ví dụ: 70% số trận kẹt Supply quanh 02:40–03:10) → tự sinh chuỗi bài tập theo tuần.

---

## PHA 3 — Thay đổi đề xuất

```mermaid
flowchart LR
  A["Người dùng đổi EN/VI"] --> B["GET /replays/:id?locale"]
  B --> C{"Có bản phân tích đúng locale và mới?"}
  C -- "Có" --> D["Trả về ngay"]
  C -- "Không" --> E{"Worker đang chạy?"}
  E -- "Có" --> F["Trả bản đang có + localizing=false, chờ worker"]
  E -- "Không" --> G["Trả bản đang có + localizing=true"]
  G --> H["Nền: tải .SC2Replay từ Storage, parse lại theo locale đích"]
  H --> I["Gemini theo locale đích (gộp request trùng)"]
  I --> J["Socket analysis:completed (kèm locale)"]
  I -. "Gemini lỗi" .-> K["Lưu tóm tắt định lượng đúng locale + cảnh báo, không 502"]
  J --> L["Client làm mới mềm, không gỡ trang"]
```

### Đợt 1 — Parser Service & Shared Types

#### [MODIFY] [parser_adapter.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/core/parser_adapter.py)
- `NOT_1V1` từ tier `zephyrus` không ném lại nữa mà chuyển tiếp sang `sc2reader` (chỉ ném sau khi mọi tier đều từ chối); `TOO_SHORT` vẫn ném ngay.
- Tier `zephyrus`: APM timeline `= 0` khi `sec < 20` (đồng bộ bất biến #1).

#### [MODIFY] [snowball_tracer.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/analytics/snowball_tracer.py) & [extractor.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/core/extractor.py)
- Thêm `safe_trade_ratio(opp_lost, player_lost)` giới hạn trần `9.99` (mất 0 quân = "flawless") dùng chung cho cả 2 nhánh phát hiện giao tranh.
- `location_hint` trả mã ổn định (`TOP_LEFT`, `CENTER`, `ARMY_VALUE_CLIFF`…) + nhãn hiển thị theo `locale`.

#### [MODIFY] [benchmark_loader.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/analytics/benchmark_loader.py)
- `detect_one_sided_match`: đối thủ `APM = 0` trong khi mình `APM > 0` (đối thủ AFK/thoát) → `one_sided_match = true`; s2protocol (cả 2 đều 0) vẫn bỏ qua.
- Thêm `one_sided_reason_vi` / `one_sided_reason_en`. Công thức Macro/Micro/Overall **giữ nguyên** (chỉ đầu vào `trade_ratio` được chặn trần).

#### [NEW] `app/analytics/badges.py` + [MODIFY] [pipeline.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/analytics/pipeline.py), [summary.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/schemas/summary.py)
- `extract_match_badges(...) -> list[MatchBadge]` (mã + giá trị bằng chứng), thêm `badges: list[MatchBadge] = []` vào `DeterministicSummary` (tương thích ngược, mặc định rỗng).

#### [MODIFY] [main.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/main.py)
- Chạy parse + render + Gemini qua `run_in_threadpool` (không chặn event loop).
- `MinimapImagePayload` mang `death_points_count` thật; `/internal/parse` nhận thêm `run_minimap` (bỏ render khi chỉ cần dịch lại).

#### [MODIFY] [coach.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/ai/coach.py), [config.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/config.py), [minimap_renderer.py](file:///c:/Vscode/TZP.GG/Web/parser-service/app/vision/minimap_renderer.py)
- 429/404/`not found` → chuyển sang model dự phòng kế tiếp; danh sách model dự phòng đọc từ `GEMINI_FALLBACK_MODELS`; thêm ngân sách tổng `GEMINI_TOTAL_BUDGET_MS` (< timeout của Node) để không đốt token sau khi Node đã hủy.
- Prompt nêu rõ `badges` là dữ kiện có thể khen trong `strengths`.
- Chữ trên ảnh minimap theo `locale`.

#### [MODIFY] [ai-report.schema.ts](file:///c:/Vscode/TZP.GG/Web/packages/shared-types/src/ai-report.schema.ts), [profile.schema.ts](file:///c:/Vscode/TZP.GG/Web/packages/shared-types/src/profile.schema.ts), [replay.schema.ts](file:///c:/Vscode/TZP.GG/Web/packages/shared-types/src/replay.schema.ts), [socket-events.ts](file:///c:/Vscode/TZP.GG/Web/packages/shared-types/src/socket-events.ts)
- `MatchBadgeSchema`, `badges` (optional + default `[]`), `one_sided_reason_vi/_en`, `SessionRecapSchema` (optional trong `ProfileStatsSchema`), `players` cho phép `length(0)` hoặc `length(2)` + `MatchDetailResponse.processing`, `localizing` / `localeFallback` trong `MatchDetailResponse`, `enrichState` trong `LiveScoutingPayload`, `locale` trong `AnalysisCompletedPayload`.

### Đợt 2 — Backend Server

#### [MODIFY] [replayRoutes.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/replays/replayRoutes.ts)
- Viết lại `generateLocalizedAnalysis` theo sơ đồ trên: không chạy khi worker đang xử lý (có ngưỡng stale 10 phút); parse lại từ Storage theo locale đích; gộp request trùng bằng `Map<key, Promise>`; chạy nền và trả ngay bản tốt nhất đang có với `localizing: true`; Gemini lỗi → lưu tóm tắt định lượng đúng ngôn ngữ, trạng thái `PARSED_READY`, `errorMessage` song ngữ, **không 502**.
- `reanalyze`: đánh dấu stale cho **mọi** locale của `matchId + slot`, cập nhật `preferredLocale`.
- `serializeLocalizedNotes` → sinh ghi chú AI từ `aiReport.key_timestamps` của locale đang xem (fallback sang lỗi gốc định lượng khi AI chưa xong); bỏ qua bản ghi `authorType: "ai"` cũ trong DB; `DELETE` ID ghi chú AI trả 400 thân thiện.
- `upload-init`: nhận `playerName`, tự xác định slot từ `Match.players` (chuẩn hóa tên bỏ clan / `#tag`) khi trận đã parse → không còn vào nhầm góc nhìn.
- Bộ helper `upsertAnalysis()` / `findOrCreate()` bắt `E11000` và đọc lại; `isValidObjectId` cho mọi tham số ID; `coach-locale` trả cùng một DTO; `tokenUsage` rỗng → `null`; danh sách replay sắp theo `playedAt` + fallback điểm khi `PARSED_READY`; ACL cho endpoint ảnh minimap; `imageUrl` tuyệt đối khi có `PUBLIC_API_URL`.

#### [MODIFY] [analysisWorker.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/replays/analysisWorker.ts)
- Khóa in-flight theo `userMatchId`; nhánh lỗi dùng `resolvedSlot`; thay `analysisDoc.save()` bằng `findOneAndUpdate`; bỏ ghi `CoachNote` AI; bỏ post-validate lần 2.
- `updateUserDrillTracker` nguyên tử (`findOneAndUpdate` có điều kiện + `$push` vào `history`, `$inc` `remainingGames`); gắn huy chương `DRILL_PASSED`.
- Khởi động server: quét job mồ côi (`QUEUED/PARSING/AI_ANALYZING` > 10 phút) → `FAILED` + cho phép upload lại.
- Phát `profile:stats_updated` với đúng `preferredLocale` của user; mọi `.catch(() => {})` → log có ngữ cảnh.

#### [MODIFY] [profileStatsService.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/profile/profileStatsService.ts)
- Sửa crash: chỉ `select` `telemetrySeries.supplyBlockIntervals` cho nhánh dự phòng, thêm `?.` cho `pillar_scores`.
- Chọn bản phân tích theo `options.locale` trước, sau đó mới đến bản bất kỳ; `localizeDrill(drill, locale)` lấy `primary_drill` cùng `metric_key` từ bản phân tích đúng ngôn ngữ, nếu không có thì dùng mẫu song ngữ theo `metricKey + targetValue`.
- Tính `sessionRecap` (A2).

#### [MODIFY] [profileSyncService.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/profile/profileSyncService.ts) & [profileRoutes.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/profile/profileRoutes.ts)
- `warnings` song ngữ theo `locale` từ request; mọi lỗi Blizzard / SC2 Pulse đều được đưa vào `warnings` (bất biến #4).
- Auto-Claim: query `matches` theo tên đã chuẩn hóa (`players.name` regex an toàn), `.select("-telemetrySeries").lean()`; query Guest theo tên thay vì tải toàn bộ.
- Thêm `idSource: "blizzard" | "sc2pulse"` cho `sc2Profiles` (bản ghi cũ: `profileId === sc2PulseCharId` → coi là SC2 Pulse) và **không bao giờ** gọi Blizzard Profile API bằng ID SC2 Pulse.
- Gọi SC2 Pulse qua `scoutingService` (dùng chung token bucket + cache).

#### [MODIFY] [authRoutes.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/auth/authRoutes.ts), [authMiddleware.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/auth/authMiddleware.ts)
- Kiểm tra `state` OAuth bắt buộc + hết hạn + giới hạn kích thước `Map`; `AbortSignal.timeout(8000)` cho token/userinfo.
- `pair-confirm` nguyên tử (`findOneAndUpdate({ code, consumed: false, expiresAt > now })` + `UserModel.updateOne($push)`); revoke bằng `$pull`.
- `activeDrill` chỉ trả về khi có `metricKey && title`, ngược lại `null`; serialize `sc2Profiles` sạch `_id`.

#### [MODIFY] [agentRoutes.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/agent/agentRoutes.ts), [scoutingService.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/scouting/scoutingService.ts)
- `/desktop-live-match?wait=1`: chờ tối đa 2.5s để trả luôn báo cáo Ladder công khai trong HTTP (vẫn phát Socket), kèm `enrichState`; AI opponent / tên rỗng trả ngay < 10ms (giữ nguyên lớp lọc Fair-Play `sanitizeFairPlayScoutingReport`).
- Làm sạch tên `&lt;CLAN&gt;<sp/>`, `#1234`; tìm theo region được gửi lên, 0 kết quả thì tìm lại mọi region.
- Gộp request trùng khi cache miss; chọn mùa mới nhất; giữ league + division; lưu `desktopLiveState` nhẹ vào user (nguyên tử) để `/profile` không báo `OFFLINE`; dọn `liveMatchEpochs` theo TTL.

#### [MODIFY] [socket.ts](file:///c:/Vscode/TZP.GG/Web/server/src/realtime/socket.ts), [storageAdapter.ts](file:///c:/Vscode/TZP.GG/Web/server/src/storage/storageAdapter.ts), [index.ts](file:///c:/Vscode/TZP.GG/Web/server/src/index.ts), [coachingRoutes.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/coaching/coachingRoutes.ts), [demoMatchData.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/demo/demoMatchData.ts), [ReplayAnalysis.ts](file:///c:/Vscode/TZP.GG/Web/server/src/models/ReplayAnalysis.ts), [accessPolicy.ts](file:///c:/Vscode/TZP.GG/Web/server/src/modules/replays/accessPolicy.ts)
- `room:join_match` kiểm tra chủ sở hữu hoặc `visibility !== "private"`; JWT hết hạn trên socket → báo `auth_expired` cho client thay vì im lặng.
- So chữ ký bằng `Buffer` độ dài cố định; làm sạch `filename`; gzip bất đồng bộ.
- Coaching dùng chung cửa sổ trận với `/profile`, lỗi song ngữ, retry khi trùng `coachingShareCode`.
- Demo song ngữ đầy đủ (kèm `badges` mẫu); mặc định locale thống nhất `en`.
- Đồng bộ version mặc định (`0.4.0` / `v2.2-locale-locked` → `v2.3`).
- `evaluateUploadDeduplication` cho phép upload lại khi job `QUEUED/PARSING` đã stale.

### Đợt 3 — Web Client

#### [MODIFY] [socket.ts](file:///c:/Vscode/TZP.GG/Web/client/src/lib/socket.ts)
```diff
-      auth: () => ({ token: localStorage.getItem("tzp_token") || undefined }),
+      auth: (cb) => cb({ token: localStorage.getItem("tzp_token") || undefined }),
```
- Thêm helper `onSocketConnect(fn)` để các trang join lại room sau mỗi lần reconnect.

#### [MODIFY] [AuthContext.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/app/AuthContext.tsx), [swrCache.ts](file:///c:/Vscode/TZP.GG/Web/client/src/lib/swrCache.ts)
- Chỉ xóa token khi 401; `clearSwrCache()` khi đăng xuất / đăng nhập / đổi tài khoản; khóa cache luôn gồm `userId + locale`; region soi đối thủ lấy từ region đang chọn.

#### [MODIFY] [MatchDetailPage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/MatchDetailPage.tsx), [MatchDetailView.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/components/coach/MatchDetailView.tsx)
- Làm mới mềm khi đổi ngôn ngữ (giữ trang, banner "Đang tạo báo cáo Tiếng Việt…"), lỗi chỉ hiện banner khi đã có dữ liệu; một nguồn duy nhất cho việc đổi ngôn ngữ (bỏ request đua).
- Trạng thái "Đang xử lý replay" khi `players` rỗng; reset state cục bộ khi đổi trận; join lại room khi reconnect; gộp 2 listener `analysis:completed`; poll có trần 3 phút.
- Hàng huy chương A3, nút "Mở xem trong SC2" / "Mở thư mục" (Desktop), localize `location_hint`, `one_sided_reason`, kết quả, modal chia sẻ; ẩn nút xóa ghi chú trên trang chỉ-đọc; sửa phím tắt `D / U`; `imageUrl` tiền tố API base.

#### [MODIFY] [HomePage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/HomePage.tsx), [ProfilePage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/ProfilePage.tsx), [CoachingPage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/CoachingPage.tsx), [LiveHubPage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/LiveHubPage.tsx), [DevicesPage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/DevicesPage.tsx), [ScoutingPage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/ScoutingPage.tsx), [LandingPage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/LandingPage.tsx), [AboutPage.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/pages/AboutPage.tsx)
- `/upload`: chỉ theo dõi `userMatchId` do chính trang khởi tạo (job nền → toast "Đã phân tích xong 1 trận nền" thay vì điều hướng); gửi `playerName`; khóa cache có `locale`.
- `/profile`: reset `stats` khi đổi user, khóa cache socket đúng định dạng, ghi cache sau sync, thẻ **Phiên cày hôm nay** (A2), toàn bộ chuỗi rò rỉ → `t(...)`.
- `/coaching`: gửi `locale`, tắt click biểu đồ trong chế độ coach.
- `/live` (popup): render theo `enrichState` (`loading` → shimmer, `ready`, `unavailable` → "Không có dữ liệu Ladder / Unranked", `signed_out` → "Đăng nhập để xem MMR đối thủ"), nhận dữ liệu thuần qua IPC (không phụ thuộc socket/đăng nhập của cửa sổ popup), bố cục gọn vừa khung, `localizeAgentNote` cho bản full-page.
- `/devices`: trạng thái enum → nhãn song ngữ, chọn màn hình hiển thị popup, hàng đợi replay chờ gửi, URL server ghép nối lấy từ cấu hình thay vì cứng `localhost:4000`.
- Mọi handler có `catch` + toast lỗi song ngữ; `setTimeout` của toast được hủy.

#### [MODIFY] [LinkedTelemetryCharts.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/components/charts/LinkedTelemetryCharts.tsx), [ProfileTrendChart.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/components/charts/ProfileTrendChart.tsx)
- `ResizeObserver` + lọc `NaN/null/Infinity` + `confine: true` + `disconnect` nhóm sync + `setOption(..., { notMerge: true })`; tên series song ngữ; escape HTML trong tooltip; `onSelectMatch` qua `useRef` để biểu đồ không vẽ lại vô ích.

#### [MODIFY] [Navbar.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/components/Navbar.tsx), [Sc2RankBadge.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/components/rank/Sc2RankBadge.tsx), [Footer.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/components/Footer.tsx), [App.tsx](file:///c:/Vscode/TZP.GG/Web/client/src/App.tsx)
- Navbar: dưới `xl` (1280px) gom bớt link phụ vào "Khám phá ▾" và rút gọn khoảng cách để **luôn 1 hàng ở 1024–1366px cả EN lẫn VI**; nút ☰ dưới 768px (nếu bro đồng ý); chặn nút Battle.net trong modal khi OAuth chưa bật.
- `Sc2RankBadge`: `SCORE` → `t("common.score")`.
- Footer/About: ẩn Discord khi link là placeholder (`isPlaceholderLink()`).
- `App.tsx`: `ErrorBoundary` toàn cục, `ScrollToTop`, route 404, `DesktopPostGameBridge` gắn toàn cục (tự mở báo cáo sau trận từ mọi trang, không chỉ `/live`).

#### [MODIFY] [en.ts](file:///c:/Vscode/TZP.GG/Web/client/src/i18n/en.ts), [vi.ts](file:///c:/Vscode/TZP.GG/Web/client/src/i18n/vi.ts), [index.ts](file:///c:/Vscode/TZP.GG/Web/client/src/i18n/index.ts), [verify_i18n.ts](file:///c:/Vscode/TZP.GG/Web/client/scripts/verify_i18n.ts)
- Thêm key cho mọi chuỗi rò rỉ, huy chương, phiên cày, `location_hint`, trạng thái thiết bị, lỗi Desktop theo mã; sửa vài bản dịch chưa tự nhiên (`nav.guest`, "Đang tự động dịch…" → "Đang tạo báo cáo…").
- Script kiểm tra mở rộng: (1) parity 100% key EN ↔ VI, (2) cảnh báo nhánh `isVi ? "X" : "X"` giống hệt nhau, (3) quét danh sách chuỗi cấm đã biết trong JSX.

### Đợt 4 — Desktop App

#### [MODIFY] [sc2Poller.ts](file:///c:/Vscode/TZP.GG/App/desktop/src/sc2Poller.ts)
- Thứ tự quyết định mới: `ScreenLoading` (và không phải replay) → `LOADING`; màn hình điểm, hoặc `allEnded && screens rỗng && trạng thái trước là IN_GAME_PASSIVE` → `POST_GAME`; vào sảnh (`screens` có `ScreenHome/Multiplayer…`) → `IDLE` dù `players` cũ còn kết quả.
- Trễ chống nhiễu: cần 3 lần lỗi liên tiếp mới rời `LOADING`; trong `IN_GAME_PASSIVE` cần ≥ 6s không phản hồi mới rời trạng thái (giữ im lặng tuyệt đối khi SC2 khựng).
- Loại trừ `isReplay`; giải mã `&lt;…&gt;`, `<sp/>`, clan, `#tag`; **không bao giờ fallback sang slot của chính mình** (không xác định được → hiển thị "Đối thủ chưa xác định", không tra MMR); `loop()` bọc `try/finally`.

#### [MODIFY] [main.ts](file:///c:/Vscode/TZP.GG/App/desktop/src/main.ts), [preload.ts](file:///c:/Vscode/TZP.GG/App/desktop/src/preload.ts)

```mermaid
sequenceDiagram
  participant SC2 as "SC2 127.0.0.1:6119"
  participant P as "Poller (250ms)"
  participant M as "Main Process"
  participant W as "Popup (pre-warm, ẩn)"
  participant S as "Server"
  SC2->>P: ScreenLoading + players
  P->>M: LOADING (epoch N)
  M->>W: popup:instant-data (tên, tộc, region)
  M->>W: showInactive() (không I/O đồng bộ trước bước này)
  M->>S: POST desktop-live-match?wait=1 (epoch N)
  S-->>M: báo cáo Ladder công khai / unavailable (≤ 2.5s)
  M->>W: popup:stats-enriched (chỉ khi epoch vẫn là N)
  SC2->>P: displayTime > 0
  P->>M: IN_GAME_PASSIVE
  M->>W: hide() + popup:reset
```

- Epoch guard cho mọi phản hồi đắp dữ liệu; cờ "đã đóng tay" theo từng màn Loading; `popup:reset` khi ẩn để không nháy đối thủ cũ; `enrichState` có kiểu rõ ràng; chưa đăng nhập → `signed_out` ngay lập tức.
- `broadcastStatus` chạy **sau** `showInactive()` và chỉ dùng dữ liệu cache (đường dẫn `SC2Switcher` cache 1 lần, thống kê thư mục cache 30s, tính bất đồng bộ).
- Popup: `did-fail-load` / `render-process-gone` → thử tải lại có backoff, chỉ đánh dấu sẵn sàng khi URL đúng; chọn màn hình theo vị trí chuột (hoặc cấu hình), `setBounds`, cao 260px, tôn trọng `TZP_USE_DIST`.
- Focus: không bao giờ gọi `focus()` khi SC2 đang chạy (mọi trạng thái); chỉ `showInactive()` + `flashFrame()` khi bật "Tự mở báo cáo"; toast Windows bị chặn trong `LOADING` và `IN_GAME_PASSIVE`.
- `requestSingleInstanceLock()` (mở lại → hiện cửa sổ cũ), `setAppUserModelId("gg.tzp.desktop")`, chặn `will-navigate` / `window.open` ra domain ngoài (mở bằng trình duyệt hệ thống), ghi config nguyên tử (`tmp + rename` + bản sao `.bak`), chuẩn hóa URL API trong `scan-and-upload`, cập nhật trạng thái sau quét hàng loạt.
- `preload.ts`: hàm hủy đăng ký dạng khối `{ ipcRenderer.removeListener(...); }`.

#### [MODIFY] [replayWatcher.ts](file:///c:/Vscode/TZP.GG/App/desktop/src/replayWatcher.ts) — triển khai A1
- Kiểm tra ổn định 2 nhịp + mở độc quyền + chữ ký MPQ; `seen` chỉ ghi sau khi upload thành công; hàng đợi thử lại bền vững; khóa in-flight dùng chung; `realpath` + chữ thường để khử trùng thư mục; `watcher.on("error")` → tự gắn lại sau 5s; gửi `playerName` khi upload để server tự xác định góc nhìn.

#### [MODIFY] [sc2Launcher.ts](file:///c:/Vscode/TZP.GG/App/desktop/src/sc2Launcher.ts)
- Tên file cache gồm `replayHash` và kiểm hash trước khi mở; lọc ứng viên cục bộ theo đúng `fileSizeBytes` trước khi hash (chống ép OneDrive tải hàng loạt); trả **mã lỗi** (`SC2_NOT_FOUND`, `DOWNLOAD_FAILED`…) để client dịch theo ngôn ngữ.

### Tài liệu

#### [MODIFY] [AGENTS.md](file:///c:/Vscode/TZP.GG/AGENTS.md)
Bổ sung các quy tắc phòng ngừa mới:
- **Locale:** Không bao giờ copy `deterministicSummary` giữa các locale; ghi chú AI là dữ liệu dẫn xuất; chuỗi hiển thị mới phải có key EN + VI và qua `verify_i18n`.
- **Socket.io:** `auth` luôn dạng callback; mọi `room:join_*` phải join lại khi reconnect và có kiểm tra quyền ở server.
- **Desktop:** Không I/O đồng bộ trên đường nóng của popup; không `focus()` khi SC2 đang chạy; poller phải có trễ chống nhiễu; watcher chỉ đánh dấu "đã xử lý" sau khi upload thành công; không fallback sang chính mình khi soi đối thủ.
- **Server:** Mọi upsert theo unique index phải xử lý `E11000`; mọi `fetch` ra ngoài phải có `AbortSignal.timeout`; mọi `.select()` phải khớp với trường được đọc; không `catch {}` im lặng.
- **Parser:** `trade_ratio` luôn qua `safe_trade_ratio`; lỗi từ chối của một tier không được chặn các tier sau.
- Thêm lệnh `npm test` của `App/desktop` vào Verification Suite.

#### [NEW] `ROADMAP.md` (thư mục gốc)
Nhóm B (B1, B2), các lỗi Low còn tồn (nếu có) trong mục "Tech Debt", và gợi ý mở rộng tiếp theo.

---

## Verification Plan

### Automated Tests

**Parser (`Web/parser-service`)** — viết thêm `tests/test_edge_cases.py` và `tests/test_badges.py`:
- `trade_ratio` khi mình mất 0 quân bị chặn ≤ 9.99, Micro không vượt ngưỡng ảo.
- Đối thủ `APM = 0` → `one_sided_match = true`; cả 2 đều 0 (s2protocol) → `false`.
- Trận 60–65s, `Tie`, timeline rỗng, không có giao tranh → không lỗi, không `NaN`, vẫn giữ `overall == round((macro + micro) / 2)`.
- `zephyrus` từ chối `NOT_1V1` → vẫn rơi xuống `sc2reader`.
- APM tier `zephyrus` = 0 trước 00:20; `one_sided_reason_vi/_en` đúng ngôn ngữ; huy chương đúng điều kiện và không trao `TRADE_MASTER` khi `one_sided_match`.
- `death_points_count` thật trong `/internal/coach`; 429 chuyển model dự phòng.

```powershell
cd C:\Vscode\TZP.GG\Web\parser-service
uv run python -m ruff check app tests scripts
uv run python -m pytest -v
```

**Web monorepo** — mở rộng `test:server` với các test: OAuth `state` bị từ chối khi thiếu/sai, ghi chú AI dẫn xuất theo locale (không nhân bản), `localizeDrill`, `isAnalysisStale` theo tuổi, làm sạch tên `&lt;CLAN&gt;<sp/>`, so chữ ký storage không ném lỗi, helper upsert xử lý `E11000`; client `verify_i18n` mở rộng.

```powershell
cd C:\Vscode\TZP.GG\Web
npm run build:shared
npm run typecheck
npm run build
npm run test:server
cd client; ..\node_modules\.bin\tsx.cmd scripts\verify_i18n.ts
```

**Desktop** — thêm `npm test` (node:test) mô phỏng chuỗi phản hồi `:6119`: sảnh còn `players` cũ → `IDLE`; trận 2 bật `LOADING`; khựng 1 nhịp không rời `LOADING`/`IN_GAME_PASSIVE`; `isReplay` không bật popup; không soi chính mình; watcher bỏ qua file chưa ổn định / sai chữ ký MPQ và thử lại sau `EBUSY`.

```powershell
cd C:\Vscode\TZP.GG\App\desktop
npm run typecheck
npm run build
npm test
```

**Live sanity** (khi backend chạy): `..\node_modules\.bin\tsx.cmd scripts\audit_profile.ts` — `trendSeries.length > 0`, `activeDrill !== null`, macro/micro phân biệt, 0 `VersionError`.

### Manual Verification (bro tự test trên Desktop App)
1. Mở `/matches/<trận Fear and Faith LE>`, đổi EN ↔ VI nhiều lần: trang không bị trắng, lý do rank / lỗi gốc / điểm sáng / ghi chú `TZP AI COACH` / nhận xét 2D đều đúng ngôn ngữ, ghi chú tay giữ nguyên.
2. Upload 1 replay ở `/upload`: thanh tiến trình chạy real-time tới 100% (không kẹt 30%).
3. Đánh 2 ván Custom vs AI liên tiếp: popup bật ở cả 2 màn Loading, tự ẩn khi vào trận, không cướp focus SC2; sau trận thấy huy chương + thẻ "Phiên cày hôm nay" cập nhật.
4. Mở 1 replay bằng nút "Mở xem trong SC2": popup soi đối thủ **không** bật.

---

[DONE] P1
[DONE] P2
[DONE] P3
[DONE] P4
[DONE] P5
[DONE] P6
[DONE] P8
[DONE] P9 — Hoàn tất kế hoạch
[DONE] P7
