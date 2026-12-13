# KIỂM TOÁN CHUYÊN SÂU CHIỀU SÂU GAME SC2 & HỌC VIỆN `/academy` (`TZP.GG`)

> **Phạm vi kiểm toán:** `Web/parser-service/app/` (3-Tier Replay Parser, 3-Layer Deterministic Analytics, Badges, Gemini AI Coach) & `Web/client/src/pages/AcademyPage.tsx`  
> **Chế độ:** Read-Only Architecture & Domain Audit · Tuân thủ 100% bất biến `AGENTS.md` (`22.4 loops/s`, `Overall = Avg(Macro, Micro)`, `one_sided_match`, khóa điểm AI `±5`, **100% Post-Game Warden-Safe**, **Patch-Resilient Curriculum**).

---

## PHẦN 1 — BẢNG KIỂM TOÁN & ĐỀ XUẤT CHỈ SỐ MỚI (PARSER TELEMETRY)

### 1.1. Chẩn đoán nhanh hiện trạng trích xuất (`parser_adapter.py` & `telemetry.py`)
Qua đối chiếu trực tiếp mã nguồn 3 tầng parser (`zephyrus` → `sc2reader` → `s2protocol`), hệ thống hiện đã chuẩn hóa tốt `22.4 loops/s`, `SQ`, `supply_blocks`, `workers` và `build_order` cơ bản, nhưng đang tồn tại **5 khoảng trống kỹ thuật cốt lõi**:
1. **Lệch dữ liệu giữa Tier 1 và Tier 2/3:** `_parse_with_zephyrus` (`parser_adapter.py:441`) đang trả về `unit_deaths=[]` rỗng, khiến mọi trận chạy qua Tier 1 chính đều mất tọa độ chết `(x, y)` và danh sách `key_units_lost`, buộc `snowball_tracer.py` rơi về fallback `ARMY_VALUE_CLIFF`. Ngược lại, `macro_mechanic_efficiency_pct` chỉ có ở Tier 1 (`zephyrus`), còn Tier 2/3 luôn bằng `None`, và `active_bases` ở Tier 2/3 luôn mặc định bằng `1`.
2. **Bỏ qua hoàn toàn Upgrade & Công trình hoàn thành:** Dù `BuildEvent.category` (`telemetry.py:18`) đã khai báo `"upgrade"`, cả 3 tier đều **chưa đọc `SUpgradeEvent`**, chưa đọc `SUnitDoneEvent` ở Tier 2/3 (không phân biệt được nhà xây xong hay bị hủy giữa chừng), và cắt cứng `build_order` ở `sec <= 420` (`[:40]`).
3. **Trường `epm` và 2 mã lỗi `FaultType` đang bị bỏ không:** `PlayerTelemetry.epm` (`telemetry.py:89`) luôn bằng `0.0`; `FaultType` (`summary.py:12-13`) đã khai báo `"LATE_EXPANSION"` và `"MACRO_MECHANIC_DROP"` nhưng `snowball_tracer.py` chưa có hàm sinh ra 2 lỗi này.
4. **Không lưu tọa độ `(x, y)` trên `BuildEvent` và bỏ qua công trình bị phá hủy trong `unit_deaths`:** Khiến bộ nhận diện Proxy/Cannon Rush và chấm giao tranh Base Trade / Snipe Tech bị mù không gian.
5. **Chưa lọc `m_killerPlayerId` khi đếm `UnitDiedEvent`:** Với Zerg/Protoss, thao tác morph đơn vị (`Drone` → công trình, `Zergling` → `Baneling`, `Roach` → `Ravager`, `Hydralisk` → `Lurker`, `Corruptor` → `BroodLord`, `HighTemplar` → `Archon`) phát sinh sự kiện chết không do địch giết nếu không kiểm tra `killer_pid`.

---

### 1.2. Bảng Đề Xuất 20 Chỉ Số Chuyên Sâu Hậu Kỳ (5 Nhóm Chuẩn)

| Mã | Tên chỉ số | Tộc / Kèo | Giá trị nâng trình thực tế | Nguồn Event (`.SC2Replay`) & Lib | Độ khả thi & Độ trễ | Ưu tiên |
|---|---|---|---|---|---|---|
| **SC2-M00** | **Tier-1 `unit_deaths` & Building Destruction Parity** (Đồng bộ dữ liệu tử trận quân + nhà ở cả 3 engine, lọc morph tự thân) | Tất cả / Mọi kèo | Khôi phục danh sách quân mất, tọa độ `(x, y)` cho Minimap `E1/E2`, và ghi nhận giá trị snipe mỏ/nhà Tech ở cả engine chính `zephyrus`. | `NNet.Replay.Tracker.SUnitBornEvent`, `SUnitInitEvent`, `SUnitDiedEvent` (`m_killerPlayerId != None` hoặc đối phương) qua `s2protocol` tracker pass nhẹ gắn kèm `zephyrus` / `sc2reader`. | **Chính xác 100%** · Thấp (`<15ms`) | **P0** |
| **SC2-M01** | **Orbital Command Energy & Calldown Breakdown** (Số MULE, Scan, Supply Drop & % thời gian tồn `>=50` năng lượng OC) | Terran / `TvX` | Vạch trần thói quen quên thả MULE (mỗi MULE trễ làm hụt ~225 khoáng tức thời), lạm dụng Scan mù thay vì MULE, hoặc phải thả `Supply Drop` chữa cháy do kẹt Depot. | `SUnitTypeChangeEvent` (`CommandCenter` → `OrbitalCommand`), `SUnitBornEvent` (`unit_type == "MULE"` — đếm MULE chuẩn 100%) + `SCmdEvent` (`ScannerSweep`, `SupplyDrop`) kết hợp mô phỏng hồi năng lượng (`+0.7875 energy/s` ở Faster) trong `sc2reader` / `s2protocol`. | **MULE count: Chính xác 100%** · **OC Energy / Scan: Ước lượng gần đúng** (sai số `±4%` khi spam lệnh lúc chưa đủ 50 energy) · Thấp (`<15ms`) | **P1** |
| **SC2-M02** | **Larva Inject Efficiency & Missed Inject Cycles** (Tỷ lệ chu kỳ Inject thực tế / tối đa trên các Hatchery có Queen) | Zerg / `ZvX` | Chỉ số sống còn số 1 của Zerg: thiếu 3 nhịp Inject trước phút `06:00` đồng nghĩa mất trắng 9 Larva (18 Zergling hoặc 9 Drone), khiến tiền tồn vọt lên dù không kẹt Supply. | **Cách chuẩn nhất từ `tracker.events`:** Cụm 3 `SUnitBornEvent("Larva")` nổ cùng một `_gameloop` tại cùng căn cứ (`650 loops = 29.0s` sau khi Inject), đối chiếu số `Hatchery/Lair/Hive` hoàn tất (`SUnitDoneEvent`) và số `Queen` sống; kết hợp `zephyrus` `inject_efficiency`. | **Chính xác 100%** cho số lần Inject nổ thành công · **Ước lượng gần đúng** (`±5%`) cho mẫu số khi Queen phải đi đuổi Reaper/Banshee · Thấp (`<20ms`) | **P1** |
| **SC2-M03** | **Hatchery Larva Capping Time** (Tổng thời gian Hatchery bị đầy `>=3` Larva tự nhiên không xài trước `08:00`) | Zerg / `ZvX` | Khi một Hatchery tồn từ `3` Larva trở lên, bộ đếm sinh Larva tự nhiên (`1 Larva / 10.71s`) bị **đóng băng hoàn toàn**. Chỉ số này bắt đúng lỗi "ngâm Larva" của người chơi Bronze–Platinum. | Theo dõi tồn kho Larva theo từng cụm tọa độ mỏ: `+SUnitBornEvent("Larva")` trừ `SUnitDiedEvent`/`SUnitTypeChangeEvent` (`Larva` → `Egg`) trong `s2protocol` / `sc2reader`. | **Ước lượng gần đúng** (sai số `±1.5s/chu kỳ` khi gán Larva về Hatchery gần nhất qua `(m_x, m_y)`) · Thấp (`<20ms`) | **P1** |
| **SC2-M04** | **Creep Spread Velocity & Tumor Survival** (Số Creep Tumor tạo mới @ `06:00`/`10:00`, tỷ lệ sống sót & bán kính phủ xa nhất từ Main) | Zerg / `ZvT`, `ZvP` | Đánh giá trực tiếp khả năng kiểm soát tầm nhìn và tốc độ cơ động quân Zerg; phân biệt người chơi chỉ đặt 1 Tumor rồi quên với người nối chuỗi Creep đều mỗi 30 giây. | `SUnitInitEvent` / `SUnitBornEvent` (`CreepTumor`, `CreepTumorQueen`, `CreepTumorBurrowed`) & `SUnitDiedEvent` trong `s2protocol` / `sc2reader`. | **Số lượng & Khoảng cách: Chính xác 100%** (không đo % diện tích ô đất nếu thiếu file `.SC2Map`) · Thấp (`<10ms`) | **P1** |
| **SC2-M05** | **Nexus Chrono Boost Efficiency & Energy Capped Time** (% năng lượng Nexus được tiêu & số giây Nexus chạm trần `200` năng lượng) | Protoss / `PvX` | Phát hiện lỗi "ngâm năng lượng Nexus" không đẩy nhanh Probe, Warp Gate hoặc nâng cấp Forge/Twilight ở 7 phút đầu, làm chậm toàn bộ mốc Timing của Protoss. | `SUnitDoneEvent("Nexus")` (khởi đầu 50 energy, hồi `+0.7875/s`) + `TargetUnitCommandEvent` / `SCmdEvent` (`ChronoBoostEnergyCost`) trong `sc2reader` / `s2protocol` + `zephyrus` `race_summary`. | **Ước lượng gần đúng** (sai số `±5%` nếu người chơi click nhầm mục tiêu ngoài tầm/đang cooldown) · Thấp (`<15ms`) | **P1** |
| **SC2-M06** | **Warp Gate Conversion Delay & Cooldown Idle Ratio** (Độ trễ đổi Gateway → WarpGate sau khi nâng cấp xong & tỷ lệ rảnh chu kỳ Warp-in) | Protoss / `PvX` | Bắt 2 lỗi kinh điển của Protoss: nghiên cứu xong `WarpGateResearch` nhưng quên biến đổi Gateway suốt 30–60s, và để Warp Gate hồi xong cooldown nhưng không triệu hồi quân khi tiền đang dư. | `SUpgradeEvent("WarpGateResearch")`, `SUnitTypeChangeEvent` (`Gateway` → `WarpGate`), và chuỗi `SUnitInitEvent` của quân Gateway (`Zealot`, `Stalker`, `Sentry`, `Adept`, `HighTemplar`, `DarkTemplar`). | **Độ trễ chuyển đổi: Chính xác 100%** · **Idle Cooldown: Ước lượng gần đúng** (`±8%` do phụ thuộc Chrono lên WarpGate) · Thấp (`<20ms`) | **P1** |
| **SC2-M07** | **Production Structure Utilization / Idle Time** (% công suất hoạt động của `Barracks/Factory/Starport/Robo/Stargate` khi chưa max `200` supply & dư tiền) | Terran, Protoss / Mọi kèo | Trả lời câu hỏi lớn nhất của rank Gold–Diamond: *"Tại sao tôi xây đủ 5 Barracks / 2 Robo mà vẫn ít quân hơn địch?"* — do nhà lính đứng không (idle) giữa các đợt giao tranh. | `SUnitDoneEvent` + `SUnitTypeChangeEvent` (nhận diện `TechLab` vs `Reactor` 2 slot) đối chiếu tổng thời gian huấn luyện chuẩn của các `SUnitBornEvent` thuộc từng nhóm nhà (chỉ tính giai đoạn `unspent_minerals >= 150` và `supply_used < 192`). | **Ước lượng gần đúng** (sai số `±6–8%` do lệnh hủy quân giữa chừng không sinh `SUnitBornEvent` và hiệu ứng Chrono Boost) · Thấp (`<25ms`) | **P1** |
| **SC2-M08** | **Per-Base Town-Hall Worker Duty Cycle (`<06:00`)** (Hiệu suất đẻ dân chuẩn hóa theo số nhà chính đang hoạt động cho T/P; tách riêng logic Larva cho Zerg) | Tất cả / Mọi kèo | Khắc phục lỗ hổng hiện tại (chỉ bắt khoảng trống `>15s` toàn cục): phát hiện trường hợp người chơi có 2–3 nhà chính nhưng chỉ bấm đẻ dân ở 1 nhà (tụt 50% tốc độ dân mà không hề có gap `>15s`!). | `SUnitBornEvent` (`SCV`, `Probe`, `Drone`), `SUnitDoneEvent` (`CommandCenter`, `Nexus`, `Hatchery`), trừ thời gian morph `OrbitalCommand` (`25s`) / `PlanetaryFortress` (`36s`). | **Chính xác 100%** cho T/P · Thấp (`<10ms`) | **P0** |
| **SC2-M09** | **Expansion Completion & Active Bases Timeline** (Mốc khởi công, hoàn thành & mất mỏ `Natural` / `Third` / `Fourth` + chuẩn hóa `active_bases` cho cả 3 tier) | Tất cả / Mọi kèo | Cho phép kích hoạt lỗi `LATE_EXPANSION` đang nằm chờ trong `summary.py:12` và so sánh chính xác nhịp mở mỏ 2, mỏ 3 theo từng kèo (`ZvT` mỏ 3 @ `02:45–03:15` vs `TvZ` mỏ 3 @ `04:30–05:15`). | `SUnitInitEvent`, `SUnitDoneEvent`, `SUnitDiedEvent` của `CommandCenter`/`Nexus`/`Hatchery` phân cụm theo khoảng cách `(m_x, m_y)` để tách Macro-Hatch / In-base CC khỏi mỏ thực tế. | **Chính xác 100%** cho mốc hoàn thành; **Ước lượng gần đúng** (`±3%`) khi tách In-base CC trước khi bay ra mỏ (`FlyingCC`) · Thấp (`<10ms`) | **P0** |
| **SC2-M10** | **Key Combat & Tech Upgrade Timings** (Mốc hoàn thành `Stim`, `Combat Shield`, `Concussive`, `Ling/Bane/Roach Speed`, `WarpGate`, `Blink`, `Charge`, `Storm`, `+1/+1`, `+2/+2`, `+3/+3`) | Tất cả / Mọi kèo | Phát hiện các pha đẩy Timing "tự sát" trước khi nâng cấp xong 10 giây (VD: lao Bio vào đánh lúc `Stimpack` mới chạy 90%, hoặc quên hoàn toàn `+1/+1` tới phút `10:00`). | `NNet.Replay.Tracker.SUpgradeEvent` (`UpgradeCompleteEvent` trong `sc2reader`, `player.upgrades` trong `zephyrus`) — đổi `_gameloop / 22.4`. | **Chính xác 100%** · Thấp (`<5ms`) | **P0** |
| **SC2-M11** | **Harass Economic Damage & Base/Tech Snipes** (Số dân bị địch giết ở `00:00–06:00` / `06:00–12:00`, số nhà chính & nhà Tech bị bắn sập) | Tất cả / Mọi kèo | Giải thích chính xác vì sao người chơi đẻ dân đều nhưng mốc `workers_at_7m` vẫn hụt sâu (do chết 14 dân bởi Widows Mine drop / Oracle / Ling runby), tách bạch lỗi "quên đẻ dân" với lỗi "thủng phòng thủ quấy rối". | `SUnitDiedEvent` lọc `unit_name in WORKER_UNIT_NAMES` **VÀ** `m_killerPlayerId == opp_pid` (loại bỏ 100% Drone morph thành nhà của Zerg!), cộng bảng giá công trình cho `BASE_BUILDING_NAMES` & Tech buildings. | **Chính xác 100%** · Thấp (`<10ms`) | **P0** |
| **SC2-M12** | **True EAPM (Effective APM) & Spam Ratio %** (Tốc độ thao tác hiệu quả sau khi lọc spam đầu trận và lệnh trùng lặp `<220ms`, ghi vào `PlayerTelemetry.epm`) | Tất cả / Mọi kèo | Bóc tách người chơi 220 APM "ảo" (spam phím tắt + click 1 điểm 10 lần/giây) với người chơi 130 EAPM thực chất; giúp `detect_one_sided_match` và điểm Micro không bị nhiễu bởi spam. | `replay.game.events` (`SCmdEvent`, `SSelectionDeltaEvent`, `SControlGroupUpdateEvent`) lọc bỏ chuỗi lệnh trùng `(ability, target)` trong `<5 gameloops` và chuỗi chọn nhóm không sinh lệnh trong `sc2reader` / `zephyrus` / `s2protocol`. | **Ước lượng gần đúng** (chuẩn xác theo quy ước EAPM `±3%` so với client SC2) · Trung bình (`35–65ms` khi giải mã `game.events`) | **P1** |
| **SC2-M13** | **PAC (Perception-Action Cycle) Latency & Screens Per Minute (SPM)** (Tốc độ chuyển màn hình & độ trễ từ lúc đổi góc nhìn camera đến lệnh đầu tiên) | Tất cả / Mọi kèo | Thước đo cơ học đẳng cấp Pro: phản ánh độ mượt khi đảo mắt giữa tiền tuyến và căn cứ (Macro-Micro multitasking), chỉ ra việc người chơi bị "đứng hình" (tunnel vision) nhìn giao tranh suốt 20s không đảo camera về nhà. | `NNet.Game.SCameraUpdateEvent` & `SCameraSaveEvent` kết hợp `SCmdEvent` trong `replay.game.events`: gom cụm điểm nhìn dịch chuyển `>=12` đơn vị bản đồ giữ `>=280ms` (`6+ loops`), đo `t_first_cmd - t_cam_settle`. | **Ước lượng gần đúng** (sai số `±40ms` do nén tần suất gửi `CameraUpdateEvent` và drag-scroll liên tục) · Cao (`70–130ms` do số lượng `CameraEvent` rất lớn) | **P2** |
| **SC2-M14** | **High-Value Unit & Spellcaster Retention Rate** (Tỷ lệ bảo toàn & tuổi thọ trung bình của `SiegeTank`, `Medivac`, `Ghost`, `Immortal`, `Colossus`, `HighTemplar`, `Disruptor`, `WarpPrism`, `Lurker`, `Viper`, `Infestor`) | Tất cả / Mọi kèo | Trong SC2, giữ sống 3 `Siege Tank` / 2 `Colossus` / 4 `Medivac` qua nhiều pha giao tranh tạo ra hiệu ứng lăn cầu tuyết khủng khiếp; mất miễn phí `Warp Prism` hay `Viper` thường làm gãy luôn thế trận. | `SUnitBornEvent` + `SUnitTypeChangeEvent` (gộp các form biến hình `SiegeTank`↔`SiegeTankSieged`, `LurkerMP`↔`Burrowed`, và loại trừ `HighTemplar` hợp thể thành `Archon`) đối chiếu `SUnitDiedEvent`. | **Chính xác 100%** · Thấp (`<15ms`) | **P1** |
| **SC2-M15** | **Composition & Armor-Tag Counter Mismatch Detector** (Phát hiện đội hình bị khắc chế cứng theo Tag giáp kéo dài `>=90s` trước giao tranh thua) | Tất cả / Mọi kèo | Nâng tầm AI Coach từ nhận xét chung chung lên tư vấn chiến thuật đúng bản chất: cảnh báo khi đánh thuần Bio không có `Ghost/Viking` trước `Colossus + Storm`, hoặc đánh thuần `Roach` húc vào `4+ Immortal / Siege Tank`, hoặc thiếu `Detector` trước `Dark Templar / Lurker`. | Tái tạo đội hình sống theo thời gian thực (`live_army[sec]` = `UnitBorn` + `TypeChange` − `UnitDied`) nhân với bảng tĩnh **Unit Attribute & Counter Tags** tại thời điểm `E1/E2`. | **Chính xác 100%** về thành phần đội hình đang sống; **Ước lượng gần đúng** cho điểm mức độ khắc chế theo heuristic Tag · Thấp (`<25ms`) | **P2** |
| **SC2-M16** | **First Scout Timing & Scout Type Classifier** (Thời điểm và loại đơn vị trinh sát đầu tiên tiếp cận vùng Main/Natural đối phương: `Worker`, `Reaper`, `Adept`, `Overlord`, `Observer`, `Hallucination`, `Scan`) | Tất cả / Mọi kèo | Phát hiện thói quen "đánh mù 100%" (không cử dân/Overlord/Reaper đi soi tới tận phút `05:00`), nguyên nhân hàng đầu khiến người chơi thua tức tưởi trước Cheese / All-in / Tech Switch. | Kết hợp tọa độ căn cứ địch từ `SUnitInitEvent` với: (1) đích đến `TargetPointCommandEvent` của đơn vị scout vào bán kính `R <= 28` quanh Main/Natural địch, (2) `SUnitDiedEvent` của đơn vị scout tại nhà địch, và (3) `ScannerSweep` tọa độ nhà địch. | **Ước lượng gần đúng** (sai số `±4–8s` vì `.SC2Replay` không lưu fog-of-war từng tick khi đơn vị đi ngang qua mà không dừng/chết; dùng thời gian di chuyển từ waypoint lệnh) · Trung bình (`35–55ms`) | **P2** |
| **SC2-M17** | **Early Free Overlord / Observer Donation Count** (Số `Overlord` / `Observer` chết lẻ miễn phí trước `06:30` không gắn với giao tranh) | Zerg, Protoss / `ZvX`, `PvX` | Mỗi Overlord bay lạc vào Marine/Queen địch ở phút `02:30–04:00` làm Zerg tốn 100 khoáng + 1 Larva **và** tự kẹt Supply `18s`; mất `Observer` đầu tiên khiến Protoss mù hoàn toàn trước Lurker/DT/Mine. | `SUnitDiedEvent` lọc `unit_name in {"Overlord", "Observer", "Overseer"}` khi `sec <= 390` và tổng thiệt hại quân chiến đấu 2 bên trong bán kính `±8s` bằng `0`. | **Chính xác 100%** · Thấp (`<5ms`) | **P1** |
| **SC2-M18** | **Spatial Proxy & Offensive Cheese Detector** (Nhận diện chính xác `Proxy Rax/Gate/Stargate/Robo/Hatch`, `Offensive Cannon Rush`, `Bunker/Spine Rush`) | Tất cả / Mọi kèo | Sửa triệt để điểm mù hiện tại của `archetype_detector.py` (không phân biệt được Forge/Cannon thủ nhà trước 12-Pool với Cannon Rush sang nhà địch, và không biết nhà lính đặt ở nhà hay Proxy ngoài bản đồ). | Tọa độ `(m_x, m_y)` trong `NNet.Replay.Tracker.SUnitInitEvent` của mọi công trình xây trước `04:00`: so sánh khoảng cách Euclid tới Main mình (`d_self`) và Main địch (`d_opp`); nếu `d_self > 45` và `d_opp < d_self * 1.15` → **100% Proxy / Offensive Cheese**. | **Chính xác 100%** · Thấp (`<5ms`) | **P0** |
| **SC2-M19** | **1.5-Base / 2-Base Worker-Cut All-in Detector** (Nhận diện các bài mở mỏ 2 bình thường nhưng cắt dân sớm để dồn quân All-in như `19-Drone Speedling/Bane Flood`, `32-Probe Chargelot/Glaive All-in`) | Tất cả / Mọi kèo | Ngăn lỗi chấm nhầm một pha `Hatch-First 19-Drone Ling Flood` thành `"Hatch First Macro"` rồi phạt nặng người chơi (hoặc đối thủ) sai bối cảnh chiến thuật. | Đối chiếu đường cong `workers` + `worker_production_timestamps` + tỷ lệ `army_value_total / (workers * 50)` trong khung `03:15–05:15` từ `TelemetryPoint` sẵn có. | **Chính xác 100%** trên dữ liệu telemetry (độ chính xác phân loại chiến thuật `~93%`) · Thấp (`<5ms`) | **P0** |

---

### 1.3. Danh Sách Các Chỉ Số Phổ Biến Bị LOẠI BỎ (Không Trích Xuất Tin Cậy Được Từ `.SC2Replay`)

1. **Tầm nhìn thực tế từng khung hình (Exact Fog-of-War / Line-of-Sight Matrix):** File `.SC2Replay` chỉ là bản ghi lệnh đầu vào + tracker định kỳ, **không** lưu bitmask sương mù chiến tranh khi quân khỏe mạnh đi lướt qua nhau; muốn biết chính xác 100% phải chạy giả lập toàn bộ client game StarCraft II (`pysc2`), quá nặng cho web backend.
2. **Sát thương gây ra theo từng kỹ năng / từng đơn vị (Per-Unit DPS / Exact Storm, EMP, Bile Damage Dealt):** `replay.tracker.events` chỉ ghi sự kiện kết liễu (`SUnitDiedEvent`) chứ không ghi log trừ HP/Shield từng phát bắn (một pha `EMP` lột 800 Shield của Protoss nhưng không ai chết sẽ có `lost_value = 0` trong replay).
3. **Độ chính xác rê chuột, Misclick & Eye-Tracking Minimap:** Replay chỉ lưu tọa độ lệnh đã phát (`SCmdEvent`) và tâm camera (`SCameraUpdateEvent`), không lưu quỹ đạo con trỏ chuột vật lý trên màn hình hay việc người chơi liếc mắt nhìn góc trái dưới Minimap.
4. **Tỷ lệ % diện tích đất bản đồ phủ Creep chính xác tuyệt đối:** File `.SC2Replay` không nhúng lưới địa hình vật cản/vực thẳm (`.SC2Map` pathing mesh), nên tính `% diện tích đất` sẽ sai số lớn ở các bản đồ nhiều hẻm núi; dùng **Số Creep Tumor sống + Bán kính vươn xa nhất (`SC2-M04`)** tin cậy hơn tuyệt đối.

---

## PHẦN 2 — DANH SÁCH ĐIỂM MÙ LÝ THUYẾT (SCORING & AI COACH)

> Mọi công thức tinh chỉnh dưới đây **bảo toàn tuyệt đối** các bất biến của `AGENTS.md`: chuẩn thời gian `game_loops / 22.4`, độc lập giữa `macro_score` (kinh tế/sản xuất) và `micro_score` (điều quân/giao tranh), `overall_score = round((macro_score + micro_score) / 2)`, cơ chế `one_sided_match`, và khóa điểm AI `±5`.

---

### `SC2-B01` — Phạt oan chỉ số `SQ` và `RESOURCE_FLOAT_SPIKE` khi người chơi đạt Max Supply (`200/200`) hoặc Zerg tích Larva chuyển Tech
- **Vị trí mã nguồn:**
  - `Web/parser-service/app/core/extractor.py` → `compute_player_spending_quotient` (dòng `50–61`).
  - `Web/parser-service/app/analytics/snowball_tracer.py` → `_detect_resource_float_spike` (dòng `192–241`).
- **Tình huống trận đấu gây chấm oan:**
  1. Trong trận Macro kéo dài 16–25 phút, một người chơi Zerg/Terran/Protoss đánh cực chuẩn chạm mốc `195–200/200` Supply và tích `3,000 khoáng / 2,000 gas` để sẵn sàng **Instant Remax** (đặc trưng sống còn của Zerg) hoặc nâng cấp cuối. Vì `compute_player_spending_quotient` lấy trung bình `unspent_total` trên **toàn bộ** mẫu `sec >= 60` (kể cả khi `supply_used >= 192` không thể đẻ thêm quân!), `SQ` bị kéo tụt từ `92` xuống `65–72`, làm mất oan `8–14` điểm `macro_score` (trọng số SQ chiếm tới `35%`!).
  2. Dưới `140` Supply, Zerg thường nhịn tiêu Larva trong `15–25s` ngay trước khi `Spire` / `HydraliskDen` / `LurkerDen` hoàn tất để đồng loạt hóa 10–14 Larva thành một đợt Mutalisk/Hydra đột biến (Tech Switch). `_detect_resource_float_spike` hiện bắt cứng ngay khoảnh khắc `unspent_minerals >= 600` dù chỉ kéo dài `10s`, gắn nhãn lỗi gốc `F_FL` cho một pha gom Larva đúng sách giáo khoa.
- **Công thức tinh chỉnh cụ thể:**
  - Trong `compute_player_spending_quotient(timeline)`: Chỉ tính SQ trên tập mẫu `spending_active = [pt for pt in timeline if pt.sec >= 60 and pt.supply_used < 190]` (nếu trận có ít hơn 6 mẫu dưới 190 supply mới fallback về `pt.sec >= 60`).
  - Trong `_detect_resource_float_spike`: Yêu cầu khoảng tồn khoáng kéo dài liên tục tối thiểu **`>= 20s`** đối với Terran/Protoss và **`>= 30s`** đối với Zerg (hoặc bỏ qua nếu ngay sau đỉnh tồn khoáng `<= 15s`, `unspent_total` sụt giảm `>= 55%` do xả đợt Larva chuyển Tech).

---

### `SC2-B02` — Bất đối xứng chu kỳ đẻ dân giữa Zerg (Larva Batching + Hiến Drone xây nhà) và Terran/Protoss (Fixed Queue + MULE/Chrono)
- **Vị trí mã nguồn:**
  - `Web/parser-service/app/analytics/snowball_tracer.py` → `_detect_worker_idle_gap` (dòng `95–138`).
  - `Web/parser-service/app/analytics/badges.py` → `extract_match_badges` (dòng `105–108`).
- **Tình huống trận đấu gây chấm oan:**
  1. `_detect_worker_idle_gap` áp cứng ngưỡng `gap > 15s` và `missed_est = gap_sec // 12` (chu kỳ 12s của 1 SCV/Probe) cho cả **Zerg**. Thực tế Zerg sản xuất theo đợt Larva: bấm 4 Drone lúc `02:05`, dùng đợt Larva tiếp theo đẻ `4 Zergling + 1 Overlord` chống Reaper, rồi bấm 5 Drone lúc `02:32` (`gap = 27s`). Zerg bị gắn lỗi `WORKER_IDLE_GAP` oan, trong khi một người chơi Terran có **2 Command Center** nhưng chỉ đẻ 1 SCV mỗi `13s` (bỏ quên hoàn toàn CC thứ 2, mất 50% sản lượng dân!) lại có `gap = 13s <= 15s` nên **thoát lỗi 100%**!
  2. Ngoài ra ở `badges.py:107`, nhánh fallback `if w5 >= 44.0:` đang lấy cứng mốc Diamond của Terran (`44`), khiến Zerg (chuẩn Diamond `52` Drone, nhưng mất thêm 6–8 Drone hóa thành công trình) và người chơi bậc Silver/Gold bị lệch tiêu chuẩn nhận huy chương `WORKER_ENGINE`.
- **Hướng tinh chỉnh cụ thể:**
  - Với **Terran & Protoss**: Tính `expected_workers_in_window = floor((window_sec - morph_pause_sec) / 12.0) * active_townhalls` (cộng hệ số Chrono cho Protoss, trừ `25s` khi CC nâng cấp lên `OrbitalCommand`); báo `WORKER_IDLE_GAP` khi `actual_trained < 0.72 * expected_workers_in_window` trong cửa sổ trượt `36s`.
  - Với **Zerg**: Chỉ báo `WORKER_IDLE_GAP` khi khoảng dừng đẻ Drone kéo dài `>= 28s` **đồng thời** không có quân chiến đấu hay công trình phòng thủ nào được sinh ra trong khoảng đó (tức là quên bấm Larva thật sự, không phải đang đẻ lính thủ nhà).

---

### `SC2-B03` — Thiếu hệ số nén nhịp độ cho 3 kèo Mirror (`ZvZ`, `TvT`, `PvP`) trong `benchmarks.json`
- **Vị trí mã nguồn:**
  - `Web/parser-service/app/analytics/benchmarks.json` (dòng `11–43`).
  - `Web/parser-service/app/analytics/benchmark_loader.py` → `evaluate_benchmarks` (dòng `111–181`) & `estimate_performance_rank` (dòng `365–443`).
- **Tình huống trận đấu gây chấm oan:**
  - `benchmarks.json` hiện áp chung một bảng `workers_at_5m` / `workers_at_7m` cho mọi đối thủ của cùng một tộc. Trong thực tế Ladder Grandmaster:
    - Ở **`ZvZ`**, một Zerg cố lên `52` Drone ở `05:00` (mốc chuẩn Diamond trong `benchmarks.json`) sẽ **thua ngay ở `04:20`** trước đợt Speedling/Baneling hoặc Roach ép nhịp của đối phương! Mốc Drone chuẩn Diamond trong `ZvZ` mở bài Macro an toàn chỉ khoảng `38–42` @ `05:00` và `54–58` @ `07:00`.
    - Ở **`PvP`**, mở bài chuẩn 2-Gate mở Nexus muộn hơn `1-Gate Fast Expand` (`PvZ`/`PvT`) khoảng `35–45s`, nên mốc Probe @ `05:00` thấp hơn `6–8` dân.
    - Ở **`TvT`**, mở bài `Double-Gas Reaper/Hellion/Cyclone/Raven` giữ an toàn trước drop/tank push nên mỏ 3 và nhịp SCV chậm hơn `TvZ` khoảng `4–6` dân @ `05:00–07:00`.
- **Công thức tinh chỉnh cụ thể:**
  - Bổ sung bảng `matchup_multipliers` vào `benchmarks.json` nhân chồng cùng `archetype_multipliers`:
    - `ZvZ`: `workers_at_5m: 0.80`, `workers_at_7m: 0.84`
    - `PvP`: `workers_at_5m: 0.86`, `workers_at_7m: 0.90`
    - `TvT`: `workers_at_5m: 0.92`, `workers_at_7m: 0.95`
    - Các kèo Non-Mirror (`TvZ`, `TvP`, `PvZ`, `ZvT`, `ZvP`, `PvT`): giữ nguyên `1.00`.

---

### `SC2-B04` — Lỗi nhận diện sai Zerg Roach an toàn thành `all_in` & Thiên lệch lối chơi (`Ling-Bane` vs `Mech/Skytoss`)
- **Vị trí mã nguồn:**
  - `Web/parser-service/app/analytics/archetype_detector.py` → `_detect_zerg` (dòng `159–165`) & `_detect_protoss` (dòng `215–221`).
  - `Web/parser-service/app/analytics/benchmark_loader.py` → `estimate_performance_rank` (`trade_curve`, dòng `526–534`).
- **Tình huống trận đấu gây chấm oan:**
  1. **Zerg Safety Roach bị ép thành `all_in`:** Ở `_detect_zerg` dòng `159`: `if natural_sec is not None and roach_warren_sec is not None and third_sec is None:` trả về `"2-Base Roach/Ravager Timing All-in", "all_in"`. Do `EARLY_WINDOW_SEC = 270` (`04:30`), **bất kỳ người chơi Zerg nào theo bài B2GM xây `RoachWarren` thủ nhà lúc `03:40` và mở mỏ 3 lúc `04:45` đều bị gán nhãn `all_in`**! Hậu quả: chỉ số `workers_at_7m` bị tắt hoàn toàn (`benchmark_loader.py:137`) và ngưỡng dân bị giảm một nửa (`0.48x`), làm điểm `macro_score` bị thổi phồng ảo dù người chơi đẻ thiếu 20 Drone!
  2. **Cannon thủ nhà bị gán nhãn `Cannon Rush Cheese`:** `_detect_protoss` dòng `215` chỉ kiểm tra `forge_sec <= 65 and cannon_sec <= 110` mà không có tọa độ `(x, y)`, nên Protoss xây Forge + Cannon ngay cửa nhà mình để chống `12-Pool` bị gọi là kẻ đi `Cannon Rush`.
  3. **Thiên lệch `trade_ratio` chống lại đội hình Zerg `Ling-Bane`:** Trong SC2, `Baneling` (`50m/25g = 75`) tự nổ khi gây sát thương — tức là mỗi lần Baneling lăn trúng Marine, `SUnitDiedEvent` luôn cộng `75` vào `player_lost_value` của Zerg! Một Zerg dẫn trước 2 mỏ dùng Ling-Bane đổi quân ở tỷ lệ `0.85x–1.05x` là đang thắng thế trận áp đảo, nhưng đường cong `trade_curve` (`benchmark_loader.py:526`, đòi `1.45x` cho Master và `1.75x` cho GM) chấm Micro của Zerg Ling-Bane thấp hơn `10–18` điểm so với Terran Mech (`Siege Tank`) hay Protoss (`Colossus/Skytoss`).
- **Công thức tinh chỉnh cụ thể:**
  - Trong `archetype_detector.py`: Mở rộng cửa sổ kiểm tra `third_sec` của Zerg lên `330s` (`05:30`) và chỉ gán `2-Base Roach All-in` khi `workers @ 05:00 <= 41` (cắt Drone thật sự). Với Cannon Rush, kiểm tra tọa độ `PhotonCannon` gần nhà địch (`SC2-M18`).
  - Trong `estimate_performance_rank`: Khi tỷ lệ thiệt hại của Zerg có `>= 35%` giá trị đến từ `Zergling`/`Baneling` **và** Zerg có lợi thế thu nhập (`avg_collection_rate_player >= 1.15 * avg_collection_rate_opp`), nhân hệ số bù `1.18x` cho `weighted_trade` trước khi đưa vào `trade_curve`.

---

### `SC2-B05` — Gom cụm giao tranh mù không gian (Gộp nhầm Multi-prong Drop / Base Trade) & Mù thiệt hại kinh tế trong `snowball_tracer.py`
- **Vị trí mã nguồn:**
  - `Web/parser-service/app/analytics/snowball_tracer.py` → `_detect_major_engagements` (dòng `267–353`).
  - `Web/parser-service/app/core/parser_adapter.py` → `APPROX_UNIT_COSTS` (dòng `73–124`).
- **Tình huống trận đấu gây hiểu sai:**
  1. **Gộp nhiều mặt trận thành 1 điểm ảo giữa bản đồ:** Dòng `280` gom mọi `UnitDeathRecord` chỉ bằng khoảng cách thời gian (`death.sec - current[-1].sec <= 18`), **bỏ qua hoàn toàn khoảng cách tọa độ `(x, y)`**. Khi Terran vừa thả 2 Medivac drop ở góc `TOP_LEFT` (mỏ chính địch) vừa giao tranh ở góc `BOTTOM_RIGHT` (mỏ 3 mình), hàm `infer_location_hint` lấy trung bình cộng `(avg_x, avg_y)` của cả hai nơi và kết luận giao tranh nổ ra ở **`CENTER` (Trung tâm bản đồ)** — nơi thực chất không có một bóng quân nào!
  2. **Bỏ sót Base Trade & Đánh giá thấp pha Drop diệt dân:** `APPROX_UNIT_COSTS` không chứa bất kỳ công trình nào (`Nexus/Hatchery/CC = 0`, `SpawningPool/Twilight = 0`), và 16 dân bị giết chỉ tính `16 * 50 = 800` giá trị (chưa đủ ngưỡng `1200` của dòng `292` để được ghi nhận là `MajorEngagement` nếu phe drop không chết quân!). Một pha Base Trade bắn sập 2 Nexus địch trong khi mất một phần quân sẽ bị chấm `trade_ratio = 0.2x` (thua thảm hại trên giấy dù thực tế thắng trận!).
- **Công thức tinh chỉnh cụ thể:**
  - Tách cụm giao tranh theo **Không-Thời gian (Spatio-Temporal Clustering)**: Hai cái chết chỉ gộp chung cụm khi `dt <= 16s` **VÀ** khoảng cách Euclid `hypot(dx, dy) <= 38.0` đơn vị bản đồ (nếu diễn ra song song ở 2 đầu bản đồ, giữ thành 2 sự kiện riêng hoặc gắn cờ `is_multi_prong = True`).
  - Bổ sung bảng giá trị chiến thuật cho công trình cốt lõi vào `APPROX_UNIT_COSTS` (`TownHall: 400`, `KeyTechStructure: 250`) và nhân trọng số kinh tế `1.5x` (`75` điểm giá trị/dân bị địch hạ) khi tính `trade_ratio` của pha quấy rối.

---

### `SC2-B06` — Lỗ hổng `detect_one_sided_match` ở rank thấp (`Bronze/Silver`) & Điều kiện nhận Huy chương trận siêu ngắn (`badges.py`)
- **Vị trí mã nguồn:**
  - `Web/parser-service/app/analytics/benchmark_loader.py` → `detect_one_sided_match` (dòng `276–346`).
  - `Web/parser-service/app/analytics/badges.py` → `extract_match_badges` (dòng `90–142`).
- **Tình huống trận đấu gây chấm oan:**
  1. **Chấm nhầm trận cân sức của hai người mới thành `one_sided_match`:** Ở dòng `313` & `330`: `low_opp_apm = opponent.apm < 55.0` → `if low_opp_apm: return True`. Khi một người chơi mới ở **Bronze/Silver** có `48 APM` đấu một trận Ladder căng thẳng 18 phút với một đối thủ cùng rank có `51 APM`, hệ thống lập tức phán **`one_sided_match = True` ("Trận chênh lệch tốc độ thao tác — đối thủ chỉ 51 APM")**, tước quyền nhận huy chương `TRADE_MASTER` (`badges.py:132`) và in cảnh báo "trận thắng dễ" gây hụt hẫng cho người mới!
  2. **Farm huy chương Macro trong trận Cheese 2 phút:** Trong một trận `12-Pool` hoặc đối thủ thoát sớm ở `02:15` (`135s`), người chơi chưa kịp xây tới cái Pylon thứ 2 nên `sb_before_6m == 0` và `avg_unspent` thấp → `badges.py` trao luôn cả 2 huy chương Macro danh giá **`CLEAN_SUPPLY`** và **`ZERO_FLOAT`**!
- **Công thức tinh chỉnh cụ thể:**
  - Trong `detect_one_sided_match`: Chỉ kích hoạt nhánh `low_opp_apm` khi `opponent.apm < 55.0` **ĐỒNG THỜI** người chơi vượt trội rõ rệt (`player.apm >= opponent.apm + 30.0` hoặc `player.apm >= 1.55 * opponent.apm`). Hai người chơi mới `48 APM vs 51 APM` là một trận đấu cân tài cân sức!
  - Trong `badges.py`: Yêu cầu thời lượng trận tối thiểu **`duration_sec >= 300` (`05:00`)** (và không phải trận đối thủ `0 APM` AFK) mới xét cấp huy chương kỷ luật đường dài `CLEAN_SUPPLY` và `ZERO_FLOAT`.

---

### `SC2-B07` — Thiếu cơ chế phân tầng sư phạm theo Rank (Pedagogical Rank Tiering) trong Prompt AI Coach (`coach.py`)
- **Vị trí mã nguồn:**
  - `Web/parser-service/app/ai/coach.py` → `build_system_instruction` (dòng `36–90`) & `build_user_prompt` (dòng `93–124`).
- **Tình huống gây tư vấn lệch trình độ:**
  - Prompt hiện tại áp dụng chung một giọng huấn luyện Grandmaster cho mọi trận đấu (đặc biệt Quy tắc 8 luôn yêu cầu nhận xét *"army spread, clumping vs concave, flank angle, positioning tip"* và để AI tự chọn `primary_drill.metric_key` bất kỳ).
  - Với người chơi **Bronze – Gold** đang bị kẹt Supply `85 giây` và chỉ có `26 dân @ 05:00`, việc khuyên họ *"chia quân đánh gọng kìm 2 hướng (flank), pre-split chống Baneling hoặc drop đa điểm"* là **phản tác dụng sư phạm**: càng cố micro giao tranh, họ càng quên đẻ dân ở nhà và thua nặng hơn!
- **Hướng tinh chỉnh cụ thể trong `build_user_prompt` (0 tốn thêm dữ liệu, hiệu quả tức thì):**
  - Tự động bơm khối `COACHING_PEDAGOGY_TIER` dựa trên `min(player.league, estimated_performance_rank.macro_rank.tier)`:
    - **Tier 1 (`Bronze` – `Gold` | `macro_score < 60`):** Khóa chặt `primary_drill.metric_key` vào 1 trong 3 gốc Macro (`supply_block_before_6m_sec`, `workers_at_5m`, `avg_unspent_minerals_early`). **CẤM** khuyên multi-prong drop, spellcaster micro hay kiting phức tạp; lời khuyên `positioning_critique` chỉ dừng ở mức cơ bản nhất (*"Gom quân dàn thành 1 hàng ngang rộng trước khi A-move, tránh đi thành hàng dọc qua hẻm hẹp"*).
    - **Tier 2 (`Platinum` – `Diamond` | `60 <= macro_score < 88`):** Mở khóa `workers_at_7m` (bão hòa mỏ 3) và `spending_quotient`; nhấn mạnh khớp nhịp nâng cấp (`+1/+1`, `Stim/Blink/Speed`) với thời điểm đẩy quân, đặt quân giữ đồi cao/vòng cung (`Concave`) và phản ứng Scout phút `02:00 / 04:00`.
    - **Tier 3 (`Master` – `Grandmaster` | `macro_score >= 88`):** Nhấn mạnh `macro_mechanic_efficiency_pct` (`>88%`), tối ưu tempo chuyển thế trận, giữ mạng đơn vị chủ lực/spellcaster, góc bọc sườn đa hướng (`Flank`) và kiểm soát khoáng tồn `<200`.

---

## PHẦN 3 — BÁO CÁO KIỂM TOÁN `/academy` CHO NGƯỜI MỚI (ZERO-TO-HERO AUDIT)

### 3.1. Chấm Điểm Hiện Trạng `AcademyPage.tsx` Theo Bài Test "Người Chơi Mới Tinh (Chưa Biết RTS)"

> **Kết luận bài test thực tế:** Hiện tại `AcademyPage.tsx` (`640 dòng`, 3 tab tĩnh) có giao diện sạch đẹp, văn phong khích lệ và chọn đúng 2 nguồn B2GM uy tín (`ViBElol` & `PiG`), đồng thời tuân thủ tốt nguyên tắc không hardcode HP/DPS. **Tuy nhiên, một người lần đầu tải StarCraft II chưa thể tự chơi trận đầu tiên và CHƯA THỂ đọc hiểu hết báo cáo `Match Detail` của TZP.GG** vì thiếu hoàn toàn hướng dẫn thao tác điều khiển sống còn (`A-move`, `Control Groups`), quy tắc bão hòa mỏ (`16+6`), giải thích định lượng các chỉ số TZP (`SQ`, `Archetype`, `Trade Ratio`), hệ thống `Armor Tags`, nguyên lý `6 Kèo đấu`, `Từ điển thuật ngữ` và `Cầu nối 2 chiều` từ trang báo cáo.

| Trụ cột nội dung `/academy` | Điểm hiện tại | Đang có gì trong `AcademyPage.tsx` | Lỗ hổng cốt tử khiến người mới bị "ngợp" hoặc không hiểu báo cáo |
|---|---:|---|---|
| **1. Nền tảng cốt lõi & Thao tác Ngày 1** | **4.0 / 10** | Giải thích 1v1 (`22.4 loops/s`), điều kiện thắng, 3 tài nguyên (Minerals/Gas/Supply), 4 bước Macro tổng quát. | Chưa phân biệt **Macro vs Micro** kèm ví dụ tại sao *"Macro thắng Micro dưới Diamond"*; thiếu quy tắc vàng **16 dân khoáng + 3 dân/mỏ gas**; thiếu giải phẫu bản đồ (`Main/Natural/Third/Ramp/High Ground`); thiếu hoàn toàn thao tác **`A-move` vs `Right-click`**, `Control Groups`, `Camera Hotkeys`, `Shift-Queue`; chưa giải thích thang đo `SQ` / `Unspent` / `Trade Ratio` trên TZP.GG. |
| **2. 3 Chủng tộc & Hệ thống Khắc chế (Patch-Resilient)** | **5.5 / 10** | Bản sắc 3 tộc, điểm mạnh/lưu ý, 4 nhóm công trình & 4 cặp đơn vị quân tiêu biểu mỗi tộc. | Chưa có hướng dẫn chọn tộc theo tính cách & mô hình **nhịp sản xuất khác biệt** (Queue vs Larva Burst vs Warp-in); thiếu 100% hệ thống **Armor / Attribute Tags** (`Light`, `Armored`, `Biological`, `Mechanical`, `Psionic`, `Massive`, `Detector`, `Splash`); thiếu nhiều quân cốt lõi hay gặp trên Ladder (`Ghost`, `Widow Mine`, `Viking`, `Ravager`, `Viper`, `Adept`, `Sentry`, `Warp Prism`, `Disruptor`, `Dark Templar`, `Observer`...). |
| **3. Nguyên lý 6 Kèo đấu (`TvZ`, `TvP`, `PvZ`, `TvT`, `ZvZ`, `PvP`)** | **0.0 / 10** | *(Chưa có hoàn toàn)* | Người mới vào trận không biết kèo này ai là bên phải ép, ai được phép mở mỏ sớm, cần che tường (`Wall-off`) thế nào và thấy dấu hiệu gì ở phút `02:00` thì phải đóng Bunker/Shield Battery khẩn cấp. |
| **4. Từ điển Thuật ngữ Song ngữ EN–VI (Searchable Glossary)** | **0.0 / 10** | *(Chưa có hoàn toàn)* | `coach.py` giữ nguyên hàng chục thuật ngữ chuẩn quốc tế bằng tiếng Anh trong báo cáo tiếng Việt (`Concave`, `Timing Attack`, `All-in`, `Natural`, `Supply Block`, `SQ`, `Flank`, `Creep`, `Chrono`...), nhưng `/academy` không có ô tra cứu nhanh. |
| **5. Lộ trình Học Phân tầng (Zero-to-Hero Path)** | **3.0 / 10** | Giải thích triết lý B2GM, quy trình 3 trận với TZP.GG, link ngoài tới YouTube `ViBElol` & `PiG`. | Đứt gãy giữa Tab 1 (kiến thức vỡ lòng) và playlist YouTube 30 tiếng bên ngoài; ngay ở Bước 4 cơ bản đã trộn lẫn yêu cầu `Concave` & `Trade Ratio > 1.2x` khiến người chơi Ngày 1 không biết cái gì cần làm trước, cái gì **được phép bỏ qua**. |
| **6. Cầu nối 2 chiều `Match Detail` ↔ `/academy`** | **0.5 / 10** | Chỉ có 1 nút một chiều `/academy` → `/demo` và 1 dòng chữ tĩnh nhắc tên metric. | Không có URL deep-link (`/academy?tab=...&focus=...`), không có bảng ánh xạ từ `fault_type`, `metric_key`, `badge_code`, `archetype_category` trên `Match Detail` sang đúng thẻ kiến thức để người chơi bấm *"Học cách sửa lỗi này"*. |

---

### 3.2. Đặc Tả Chi Tiết 6 Mảng Nội Dung Cần Bổ Sung (Chuẩn Sư Phạm & Patch-Resilient)

#### Mảng 1 — Nền Tảng Cốt Lõi, Thao Tác Sống Còn & Cách Đọc Báo Cáo TZP.GG
1. **Macro vs. Micro (Ví dụ trực quan "20 thắng 8"):**
   - **Macro (Kinh tế & Sản xuất — 80% chiến thắng từ Bronze đến Diamond):** Thu thập tài nguyên, đẻ dân, xây Supply, mở mỏ mới và biến tiền thành quân.
   - **Micro (Điều khiển quân giao tranh — 20% hoàn thiện):** Dàn đội hình, lùi bắn (`Kiting`), tung kỹ năng.
   - *Quy luật bất biến:* Một đạo quân **20 Marine chỉ bấm `A-move` rồi thả tay ra** luôn nghiền nát **8 Marine được điều khiển ở tốc độ 300 APM**. Dưới mức Diamond, người thắng gần như luôn là người có cục quân to hơn nhờ Macro tốt hơn.
2. **Quy tắc Vàng Bão Hòa Mỏ (Worker Saturation `16 + 6 = 22`):**
   - Mỗi căn cứ chuẩn có 8 cụm khoáng và 2 mỏ Gas: hiệu suất tối đa đạt ở **16 dân đào khoáng (`16/16`, 2 dân/cục)** + **3 dân mỗi mỏ Gas (`3/3 x 2 = 6`)** = **22 dân/mỏ**.
   - Dân thứ 17–24 ở cụm khoáng khai thác kém hiệu quả hơn hẳn, và quá 24 dân (hiện chữ đỏ `28/16`) là dân đứng nhìn nhau hoàn toàn vô ích → Phải mở mỏ mới và chuyển dân dư (`Maynard / Worker Transfer`) sang mỏ mới! Mục tiêu chuẩn của mọi trận Macro là **3–4 mỏ bão hòa (`66–80` dân)**.
3. **Giải phẫu Bản đồ 1v1 (Map Anatomy):**
   - `Main Base` (Mỏ chính khởi đầu trên đồi cao) → `Ramp` (Con dốc hẹp dẫn xuống — nơi Terran/Protoss phải xây tường **`Wall-off`** chặn Zergling) → `Natural` (Mỏ phụ số 2 nằm ngay cửa nhà, dễ bảo vệ nhất) → `Third / Fourth Base` (Mỏ 3, mỏ 4 mở ra ngoài bản đồ, quyết định sức mạnh giữa trận) → `High Ground Advantage` (Quân đứng dưới dốc **không nhìn thấy và không bắn lên được** quân trên đồi cao nếu không có đơn vị bay/đứng trên dốc soi sáng!).
4. **4 Thao Tác Điều Khiển Sống Còn Ngày 1 (Day-1 Controls):**
   - **`A-Move` (`Phím A + Chuột trái` ra đất) vs `Right-Click` (`Chuột phải`):** Chuột phải ra mặt đất là lệnh **Đi bộ (`Move Command`)** — quân của bạn sẽ đi xuyên qua đội hình địch và chịu chết mà **không bắn trả một viên đạn nào**! Khi giao tranh, 95% thời gian phải dùng **`A + Chuột trái` (`Attack-Move`)** để quân vừa tiến vừa tự động bắn kẻ địch gần nhất.
   - **`Control Groups` (Nhóm điều khiển `Ctrl + 1..5`, thêm quân bằng `Shift + 1..5`):** Quy ước tối giản cho người mới: **Phím `4` hoặc `5` = Toàn bộ Nhà chính** (bấm `4` → bấm phím đẻ dân mất đúng 0.5 giây mà không cần kéo màn hình về nhà!); **Phím `3` = Nhà sản xuất quân**; **Phím `1`, `2` = Quân chủ lực**.
   - **`Camera Hotkeys` (`Ctrl + F1..F4` lưu vị trí mỏ 1..4, bấm `F1..F4` nhảy tức thì):** Thay thế thói quen rê chuột lê lết qua mép màn hình; rất cần cho Zerg Inject và Protoss/Terran chống drop.
   - **`Shift-Queue` (Giữ `Shift` xếp chuỗi lệnh):** Cho công nhân xây nhà Supply xong giữ `Shift + Chuột phải` vào cục khoáng để dân tự quay lại làm việc, không bao giờ có dân đứng chơi (`Idle Worker`).
5. **Cách Đọc Hiểu 5 Chỉ Số Cốt Lõi Trên Báo Cáo TZP.GG:**
   - **`Spending Quotient (SQ)`:** Điểm tổng hợp đo khả năng tiêu tiền tương ứng với mức thu nhập (thu nhập càng cao mà tiền tồn càng thấp thì SQ càng cao). *Thang tham chiếu nhanh:* `< 55` (Tiền ứ đọng nhiều, thiếu nhà lính) · `60–74` (Khá — chuẩn Gold/Platinum) · `75–85` (Tốt — chuẩn Diamond/Master) · `90+` (Cỗ máy tiêu tiền cấp Grandmaster).
   - **`Supply Block` (`s` & `%`):** Số giây kim đồng hồ Supply chạm trần đỏ (`46/46`, dưới `200`), đóng băng 100% nhà chính và nhà lính. Mục tiêu vàng: **`< 15s` trước phút `06:00`**.
   - **`Early Unspent Minerals (Khoáng tồn sớm)`:** Trung bình khoáng chưa tiêu trong 7 phút đầu. Cứ mỗi `400` khoáng nằm im trong kho là bạn đang chấp đối thủ 1 căn cứ mới hoặc 8 Marine trên bản đồ.
   - **`Trade Ratio` (Tỷ lệ trao đổi quân ở `E1`, `E2`):** `Giá trị quân địch bị diệt / Giá trị quân mình mất`. `> 1.2x` là giao tranh lời; `< 0.8x` là giao tranh lỗ (thường do đánh lên dốc hẹp, trúng sát thương lan `Splash`, hoặc thiếu nâng cấp/khắc chế).
   - **`Overall = Avg(Macro, Micro)` & `Active Drill (3 trận)`:** Giải thích rõ vì sao TZP.GG tách riêng thẻ **Macro Rank** và **Micro Rank**, cùng cơ chế bài tập 1 mục tiêu duy nhất trong 3 trận liên tiếp.

---

#### Mảng 2 — 3 Chủng Tộc, Hệ Thống `Armor / Attribute Tags` & Ma Trận Binh Chủng Bền Vững Theo Patch
1. ** Chọn Tộc & Hiểu Đúng 3 Mô Hình Nhịp Sản Xuất:**
   - **Terran — Dây chuyền công nghiệp đều đặn (`Continuous Queue + Add-ons`):** Hợp với người thích phòng thủ vị trí chắc chắn, hỏa lực súng đạn/pháo kích và nhịp tay đều đặn. Sản xuất chạy nối đuôi liên tục kèm `Tech Lab` (mở quân công nghệ/nâng cấp) hoặc `Reactor` (nhân đôi 2 quân cơ bản cùng lúc).
   - **Zerg — Nhịp thở bùng nổ theo đợt Larva (`Burst Wave Economy`):** Hợp với người thích tốc độ cao, phủ bản đồ rộng và phản ứng linh hoạt. Mọi thứ từ dân đến quân đều sinh ra từ `Larva` — quy tắc sống còn của Zerg là **không trộn lẫn nửa vời**: khi an toàn thì biến toàn bộ Larva thành `Drone`; khi địch sắp đánh thì biến 100% Larva thành `Quân`.
   - **Protoss — Quân đoàn tinh nhuệ & Triệu hồi tiền tuyến (`Cooldown Warp-in + Power Tech`):** Hợp với người thích đơn vị chất lượng cao, phép thuật diện rộng mạnh mẽ và chủ động ép nhịp. Bộ binh từ `Warp Gate` xuất hiện tức thì trong vài giây ngay tại chiến trường nhờ `Pylon` hoặc máy bay `Warp Prism`.
2. **Hệ Thống 8 Nhãn Thuộc Tính & Cơ Chế Khắc Chế Bất Biến (`Armor & Combat Tags`):**
   - `Light` *(Giáp nhẹ — Marine, Zergling, Baneling, Hydralisk, Zealot, Adept, Phoenix, Mutalisk)*: Kỵ nhất **Sát thương cộng thêm lên Light & Sát thương lan (`Splash`)** như Hellbat, Baneling, Colossus, Archon, Psionic Storm, Widow Mine.
   - `Armored` *(Giáp nặng — Marauder, Siege Tank, Thor, Roach, Lurker, Ultralisk, Stalker, Immortal, Void Ray)*: Bị xuyên phá cực mạnh bởi các **chuyên gia diệt giáp nặng** (`Immortal`, `Marauder`, `Siege Tank`, `Lurker`, `Void Ray`, `Corruptor`).
   - `Biological` *(Sinh học — Toàn bộ quân Zerg, bộ binh Bio Terran, bộ binh Zealot/Templar Protoss)*: Chịu sát thương đặc trị sinh học từ `Archon`, `Hellbat/Hellion`, `Ghost Snipe`, `Spore Crawler` (riêng Zerg).
   - `Mechanical` *(Cơ giới — Xe cơ giới/máy bay Terran, hầu hết Robot/Tàu bay Protoss)*: Có thể sửa chữa (`SCV Repair`), chịu ảnh hưởng kỹ năng chống cơ giới (`Interference Matrix` của Raven).
   - `Psionic` *(Tâm linh — Ghost, Queen, Infestor, Viper, High Templar, Archon, Sentry, Oracle)*: Nhạy cảm với `Ghost EMP` (đốt năng lượng & khiên) và `High Templar Feedback` (phản sát thương theo năng lượng đang giữ).
   - `Massive` *(Khổng lồ — Thor, Battlecruiser, Ultralisk, Brood Lord, Colossus, Archon, Carrier, Tempest)*: Không bị làm chậm bởi đạn Marauder, nghiền nát `Force Field` của Sentry; riêng `Colossus` quá cao nên **bị cả đơn vị chống không (`Viking`, `Corruptor`) bắn trúng**!
   - `Cloaked / Burrowed` vs `Detector` *(Tàng hình / Độn thổ vs Soi tàng hình)*: Đơn vị tàng hình (`Dark Templar`, `Banshee`, `Ghost`, `Widow Mine`, `Lurker`) sẽ hủy diệt cả đạo quân nếu bạn không mang theo **`Detector`** (`Raven / Missile Turret / Scan` cho Terran; `Overseer / Spore Crawler` cho Zerg; `Observer / Photon Cannon / Oracle Revelation` cho Protoss).
   - `Splash / AoE` *(Sát thương diện rộng)*: Quân càng tụm thành một cục tròn (`Clumping`) thì càng bốc hơi nhanh trước `Siege Tank`, `Baneling`, `Lurker`, `Colossus`, `High Templar Storm`, `Disruptor` → Cách khắc chế phổ quát là **Dàn rộng vòng cung (`Concave / Pre-split`)**.
3. **Ma Trận Đơn Vị Quân Cốt Lõi Bổ Sung Cho Mỗi Tộc (Patch-Resilient — Chỉ Vai Trò, Tag & Khắc Chế Mềm/Cứng):**
   - *Terran (8 đơn vị chuẩn):* `Marine` (`Light, Bio`), `Marauder` (`Armored, Bio`), `Hellion / Hellbat` (`Light, Mech/Bio — khắc Light`), `Widow Mine` (`Light, Mech, Burrowed AoE`), `Siege Tank` (`Armored, Mech — khắc Armored & cụm quân đất`), `Medivac` (`Armored, Mech — hồi máu Bio & Drop`), `Viking` (`Armored, Mech — chuyên diệt Air tầm xa & Colossus`), `Ghost` (`Bio, Psionic — chuyên khắc High Templar/Archon bằng EMP & Zerg Tier-3 bằng Snipe`), kèm `Raven` (`Detector`).
   - *Zerg (9 đơn vị chuẩn):* `Queen` (`Bio, Psionic`), `Zergling` (`Light, Bio`), `Baneling` (`Bio — Splash diệt Light`), `Roach` (`Armored, Bio`), `Ravager` (`Bio — không mang tag Armored!, có Corrosive Bile phá Siege/Force Field`), `Hydralisk` (`Light, Bio — DPS đất & trời`), `Lurker` (`Armored, Bio, Burrowed Splash — diệt mọi quân đất`), `Corruptor / Brood Lord` (`Armored, Bio — thống trị bầu trời & ép công sự`), `Viper / Infestor` (`Bio, Psionic — kéo quân chủ lực `Abduct`, mù pháo `Blinding Cloud`, trói chân `Fungal`), kèm `Overseer` (`Detector`).
   - *Protoss (9 đơn vị chuẩn):* `Zealot (Charge)` (`Light, Bio`), `Stalker (Blink)` (`Armored, Mech`), `Adept / Sentry` (`Light — trinh sát Shade / chắn khiên Guardian Shield & Force Field`), `Immortal` (`Armored, Mech — vua diệt Armored`), `Colossus` (`Armored, Mech, Massive — quét sạch Light`), `Disruptor` (`Armored, Mech — cầu nổ Nova diệt cụm quân nặng`), `High Templar / Archon` (`Bio/Massive, Psionic — Storm AoE & diệt Bio`), `Warp Prism` (`Armored, Mech — trạm Warp-in di động`), `Carrier / Void Ray / Oracle` (`Skytoss & Harass`), kèm `Observer` (`Detector`).

---

#### Mảng 3 — Cẩm Nang Nguyên Lý 6 Kèo Đấu (`TvZ`, `TvP`, `PvZ`, `TvT`, `ZvZ`, `PvP`)
Mỗi thẻ kèo đấu trên `/academy` trình bày gọn trong 4 gạch đầu dòng thực chiến:
1. **`TvZ` (Cuộc đua Nhịp độ vs Độ phủ Bản đồ):** Terran thường đóng vai chủ động ép nhịp (dọn Creep, thả drop/đẩy Timing khi vừa xong `Stim + 1/1` hoặc `2/2`) để không cho Zerg lên `80 Drone` + `Hive` tự do; Zerg phòng thủ bằng `Queen + Creep`, kéo dài trận đấu sang Tier 3 (`Lurker/Ultralisk/Viper`). *Red Flag khi Scout:* Zerg không có mỏ 3 trước `03:30` → cảnh giác `Roach/Ravager` hoặc `Baneling Bust`; Terran không có mỏ 2 trước `02:15` → cảnh giác `2-Rax Proxy` hoặc `1-1-1 Hellbat/Banshee`.
2. **`TvP` (Cơ động Đa hướng vs Sức mạnh Công nghệ AoE):** Protoss có lợi thế mở mỏ và tạo "quả cầu tuyết" sát thương diện rộng (`Colossus`, `Storm`, `Disruptor`); Terran khắc chế bằng tốc độ drop nhiều hướng kéo giãn đội hình Protoss và bổ sung `Viking` (bắn Colossus) hoặc `Ghost` (`EMP` xóa khiên & năng lượng Templar). *Red Flag khi Scout:* Protoss giấu nhà Tech trên bản đồ (chỉ thấy 1 Pylon ở nhà chính) → coi chừng `Proxy Stargate/Robo` hoặc `Dark Templar` (cần Turret/Scan trước `04:30`).
3. **`PvZ` (Phòng tuyến Cửa mỏ & Khắc chế Công nghệ):** Protoss **bắt buộc** phải xây tường hẹp (`Wall-off`) ở cửa mỏ 2 chừa đúng 1 ô đặt Zealot/Adept giữ `Hold Position` để không bị Zergling tràn vào nướng sạch Probe; giữa trận chuyển sang `Immortal + Archon + Chargelot/Storm` hoặc `Skytoss`. Zerg tìm cách phá nhịp bằng `Roach/Ravager`, `Ling runby` rồi chuyển `Lurker` hoặc `Corruptor + Viper`. *Red Flag khi Scout:* `Spawning Pool` đang đập từ rất sớm khi dân đi soi vừa tới (`12-Pool`) → hoàn tất tường kín + đặt `Forge/Cannon` hoặc `Zealot + Shield Battery` ngay!
4. **`TvT` (Kèo Cân Não Vị Trí & Kiểm Soát Không Phận):** Ai chiếm được vị trí cắm `Siege Tank` kết hợp ưu thế tầm nhìn trên không (`Viking`) sẽ khóa chặt đường tiến quân của người kia; tuyệt đối không lao mù vào hàng Tank đã cắm nòng. *Red Flag khi Scout:* Thấy 2 mỏ Gas rất sớm ở nhà chính địch nhưng không có Command Center mỏ 2 → chuẩn bị đỡ `Reaper/Hellion/Cyclone` hoặc `Cloak Banshee`.
5. **`ZvZ` (Con Dao Hai Lưỡi: Đao Kiếm Đầu Trận → Đấu Roach Giữa Trận):** Kèo nhanh nhất game vì cả hai bên đều có thể biến toàn bộ Larva thành `Speedling + Baneling` trong chớp mắt. Đầu trận đặt 2 Overlord canh đường hành quân + dùng `Queen` bít dốc; giữa trận xoay quanh số lượng & nâng cấp `Roach + Ravager` chuyển dần lên `Lurker`. *Red Flag khi Scout:* Overlord đầu tiên thấy lính Zergling địch đã chạy giữa bản đồ lúc `01:45` (`12-Pool`) hoặc địch không đẻ Drone ở mỏ 2 → ngừng đẻ Drone ngay lập tức, lên `Baneling Nest / Spine Crawler`!
6. **`PvP` (Đấu Trí Công Nghệ & Kỷ Luật Phản Ứng):** Mọi đường công nghệ (`Blink Stalker`, `Robotics Immortal`, `Stargate Oracle/Phoenix`, `Dark Shrine`) đều khắc chế vòng tròn nhau nên thông tin từ bóng `Adept Shade`, `Sentry Hallucination Phoenix` hoặc `Observer` quyết định nửa trận đấu; đầu trận thường mở 2 Gateway ở trên dốc chính trước khi xuống mỏ 2. *Red Flag khi Scout:* Địch chỉ có 1 Pylon ở nhà chính hoặc lên 3–4 Gateway không mở Nexus → giữ `Shield Battery` ở cửa mỏ và đẻ quân liên tục!

---

#### Mảng 4 — Từ Điển Thuật Ngữ SC2 Song Ngữ EN–VI Có Tìm Kiếm (Searchable Glossary — 3 Nhóm Chuẩn)
- **Giữ nguyên 100% thuật ngữ tiếng Anh gốc** (khớp hoàn toàn với từ vựng Gemini AI Coach xuất ra), có ô tìm kiếm tức thời (search theo tên tiếng Anh hoặc nghĩa tiếng Việt) và bộ lọc 3 nhóm:
  1. **Chiến thuật & Nhịp trận (`strategy_tempo` — 10 mục):** `Cheese`, `All-in`, `Timing Attack`, `Macro Game`, `Proxy`, `Rush`, `Tech Switch`, `Transition`, `Greed`, `Tempo`.
  2. **Giao tranh & Micro (`combat_micro` — 12 mục):** `A-move`, `Move Command (Misclick)`, `Stutter-step / Kiting`, `Pre-split`, `Concave`, `Choke Point`, `Focus Fire / Target Fire`, `Flanking`, `Runby`, `Drop / Multi-prong`, `Base Trade`, `Zone Control / Siege`.
  3. **Kinh tế, Bản đồ & Phòng thủ (`economy_map_defense` — 14 mục):** `Main / Natural / Third`, `Wall-off`, `Hold Position (Door Unit)`, `SimCity`, `Worker Saturation (16+6)`, `Maynard (Worker Transfer)`, `Supply Block`, `Floating (Unspent)`, `Spending Quotient (SQ)`, `High Ground Advantage`, `Creep`, `Detection`, `MULE / Scan`, `Larva Inject`, `Chrono Boost`, `Instant Remax`.

---

#### Mảng 5 — Lộ Trình Học Phân Tầng 4 Cấp (Zero-to-Hero Anti-Overwhelm Path)
Thay vì ném toàn bộ kiến thức vào mặt người mới cùng lúc, thiết kế thanh chọn **"Bạn đang ở giai đoạn nào?"** kèm hộp **"Được phép BỎ QUA ở bậc này"** (Permission to Ignore — bí quyết tâm lý cốt lõi của B2GM giúp người mới không nản):

| Bậc lộ trình | Đối tượng | 3 Nhiệm vụ DUY NHẤT cần làm | Những thứ ĐƯỢC PHÉP BỎ QUA (Chống ngợp) | Bài tập TZP.GG gắn kèm |
|---|---|---|---|---|
| **Bậc 0 — Ngày 1 (`First Boot`)** | Mới tải game, chưa từng chơi RTS | 1. Bật 3 cài đặt chuẩn (*Display Build Grid*, *Always Show Health Bars*, *Enable Enemy Unit Selection*).<br>2. Gán Nhà chính vào phím `4`/`5`, tập bấm đẻ dân + xây nhà Supply.<br>3. Đánh 2 trận vs A.I. chỉ dùng **`A-move` (`A + Click`)**. | Build order chuẩn từng giây, đi soi bài đối thủ, điều khiển kỹ năng phép thuật, chia nhiều đạo quân. | Chạy thử `/demo` hoặc upload 1 replay vs A.I. để xem biểu đồ dân & Supply. |
| **Bậc 1 — `Bronze → Gold` (`Macro Engine`)** | Đã biết điều khiển cơ bản, hay thua vì thiếu quân | 1. Đẻ dân không ngắt quãng tới `66+` dân (đủ `16 khoáng + 6 gas` mỗi mỏ).<br>2. Xây trước nhà Supply, giữ kẹt Supply `< 25s` trước `06:00`.<br>3. Tiêu sạch tiền tồn bằng cách thêm nhà lính rồi `A-move` khi đông quân. | Multi-prong drop, pre-split phức tạp, các spellcaster khó (`Ghost`, `Viper`, `High Templar`). | `workers_at_5m`, `supply_block_before_6m_sec`, `avg_unspent_minerals_early` (chuỗi 3 trận). |
| **Bậc 2 — `Platinum → Diamond` (`Scout, Upgrades & Concave`)** | Macro đã quen tay, bắt đầu thua do Cheese hoặc giao tranh lỗ | 1. Cử dân/Overlord/Reaper kiểm tra mỏ 2 (`Natural`) của địch lúc `02:00`.<br>2. Chạy nâng cấp công/thủ (`+1/+1` → `+2/+2`) nối liền mạch và mở mỏ 3 đúng nhịp.<br>3. Dàn rộng vòng cung (`Concave`) trước khi vào giao tranh, có `Detector` phòng tàng hình. | Micro 3 mặt trận cùng lúc, tối ưu từng phần trăm năng lượng cuối trận. | `workers_at_7m`, `spending_quotient`, `total_supply_block_sec` + xem thẻ Minimap `E1/E2`. |
| **Bậc 3 — `Master+` (`Tempo, Mechanics & Multitasking`)** | Nền tảng vững, muốn bứt phá MMR đỉnh cao | 1. Đạt hiệu suất cơ chế tộc (`Inject / MULE / Chrono`) `> 85%` cả khi đang đánh nhau.<br>2. Tấn công/quấy rối đa hướng (`Multi-prong / Runby`) ép nhịp mà không trễ Macro ở nhà.<br>3. Bảo toàn đơn vị chủ lực/spellcaster và bọc sườn (`Flank`) nhiều góc. | *(Không bỏ qua — giai đoạn tinh chỉnh từng chi tiết nhỏ theo kèo đấu)*. | `macro_mechanic_efficiency_pct` (`>85%`) & tối ưu `Trade Ratio >= 1.4x`. |

---

### 3.3. Bảng Cầu Nối 2 Chiều Giữa Báo Cáo Trận Đấu (`Match Detail` / `/profile`) ↔ `/academy`

> Bảng dưới đây là đặc tả trực tiếp để gắn nút **`?` (Tooltip nhanh)** và nút **`"Học cách khắc phục →"`** ngay trên thẻ `Root Cause Chain`, `Benchmark Table`, `Active Drill`, `Badges` và `2D Minimap Positioning Critique` của trang báo cáo trận đấu.

| Nguồn trên Báo cáo Trận đấu (`Match Detail` / `Profile`) | Mã định danh kỹ thuật (`code` / `key`) | Đích trỏ Deep-Link tới `/academy` (`tab` + `focusId`) | Tiêu đề thẻ bài học & Hành động gợi ý hiển thị cho người chơi |
|---|---|---|---|
| **Root Fault (`F1..F3`)** | `EARLY_SUPPLY_BLOCK` | `/academy?tab=basics&focus=concept-supply-discipline` | **Kỷ luật xây trước nhà Supply** — Quy tắc chừa `6–8` Supply trống & nhịp đặt Depot/Overlord/Pylon theo mỏ. |
| **Root Fault (`F1..F3`)** | `WORKER_IDLE_GAP` | `/academy?tab=basics&focus=concept-constant-workers` | **Đẻ dân không đứt quãng & Phím tắt Nhà chính** — Cách dùng Control Group nhà chính đẻ dân trong 0.5s. |
| **Root Fault (`F1..F3`)** | `RESOURCE_FLOAT_SPIKE` | `/academy?tab=basics&focus=concept-spending-quotient` | **Cách xả khoáng tồn (Production Scaling)** — Khi nào cần thêm nhà lính, Macro Hatchery hoặc mở mỏ mới. |
| **Root Fault *(P1 kích hoạt)*** | `LATE_EXPANSION` | `/academy?tab=basics&focus=concept-saturation-and-bases` | **Quy tắc bão hòa `16+6` & Nhịp mở mỏ 2 / mỏ 3** — Dấu hiệu mỏ cũ sắp đầy và thời điểm chuyển dân. |
| **Root Fault *(P1 kích hoạt)*** | `MACRO_MECHANIC_DROP` | `/academy?tab=races&focus=mechanic-race-active` *(tự khớp T/Z/P của trận)* | **Tối ưu cơ chế tộc (`MULE` / `Larva Inject` / `Chrono Boost`)** — Cách ghép cơ chế tộc vào chu kỳ 25 giây. |
| **Benchmark / Active Drill** | `workers_at_5m` | `/academy?tab=basics&focus=concept-constant-workers` | **Chạm mốc dân phút `05:00`** — Chuẩn bão hòa 2 mỏ đầu trận theo từng chủng tộc. |
| **Benchmark / Active Drill** | `workers_at_7m` | `/academy?tab=basics&focus=concept-saturation-and-bases` | **Vận hành kinh tế 3 mỏ phút `07:00`** — Mở mỏ 3 đúng nhịp và bảo vệ dân trước quấy rối. |
| **Benchmark / Active Drill** | `supply_block_before_6m_sec` | `/academy?tab=basics&focus=concept-supply-discipline` | **Xóa bỏ Kẹt Supply 6 phút đầu** — Xây dựng phản xạ nhìn góc phải trên màn hình sau mỗi đợt đẻ quân. |
| **Benchmark / Active Drill** | `total_supply_block_sec` | `/academy?tab=roadmap&focus=stage-bronze-gold` | **Duy trì trần Supply xuyên suốt trận đấu** — Tránh kẹt Supply dây chuyền khi mất Overlord/Pylon/Depot. |
| **Benchmark / Active Drill** | `spending_quotient` | `/academy?tab=basics&focus=concept-spending-quotient` | **Hiểu & nâng điểm `Spending Quotient (SQ)`** — Tại sao tiền trong kho không biết bắn súng. |
| **Benchmark / Active Drill** | `avg_unspent_minerals_early` | `/academy?tab=glossary&focus=term-floating` | **Khắc phục lỗi Tồn khoáng sớm (`Floating`)** — Khớp số nhà sản xuất quân với số mỏ đang đào. |
| **Benchmark / Active Drill** | `macro_mechanic_efficiency_pct` | `/academy?tab=races&focus=mechanic-race-active` | **Chuẩn hóa chu kỳ năng lượng nhà chính (`OC` / `Queen` / `Nexus`)** — Bí quyết bùng nổ sản lượng cấp Master. |
| **Post-Game Badge** | `CLEAN_SUPPLY` | `/academy?tab=basics&focus=concept-supply-discipline` | **Huy chương Kỷ Luật Supply** — Giải thích tiêu chuẩn `0s` kẹt trước `06:00` và `<2%` cả trận. |
| **Post-Game Badge** | `WORKER_ENGINE` | `/academy?tab=basics&focus=concept-constant-workers` | **Huy chương Động Cơ Kinh Tế** — Cách duy trì lợi thế dân sang giai đoạn giữa trận. |
| **Post-Game Badge** | `ZERO_FLOAT` | `/academy?tab=basics&focus=concept-spending-quotient` | **Huy chương Tiêu Tiền Sắc Bén** — Chuẩn chuyển hóa tài nguyên thành sức mạnh quân sự tức thời. |
| **Post-Game Badge** | `TRADE_MASTER` | `/academy?tab=glossary&focus=term-concave` | **Huy chương Bậc Thầy Giao Tranh (`>=1.5x`)** — Nguyên lý vòng cung, nâng cấp và khắc chế Tag giáp. |
| **Post-Game Badge** | `DRILL_PASSED` | `/academy?tab=roadmap&focus=stage-progression` | **Hoàn thành Bài tập 3 trận!** — Xem bước nâng cấp kỹ năng tiếp theo trong lộ trình B2GM. |
| **Layer 1 Archetype** | `cheese` / `all_in` / `timing_attack` / `macro` | `/academy?tab=glossary&focus=term-archetypes` | **Phân biệt `Macro`, `Timing Attack`, `All-in` & `Cheese`** — Tại sao hệ thống tự điều chỉnh mục tiêu số dân theo bài đánh. |
| **Match Context Matchup** | `TvZ`, `TvP`, `PvZ`, `TvT`, `ZvZ`, `PvP` | `/academy?tab=matchups&focus=matchup-{canonical}` | **Cẩm nang kèo đấu & Dấu hiệu Scout sống còn** — Mở đúng thẻ kèo của trận vừa đánh (`PvT` tự ánh xạ về `TvP`). |
| **2D Minimap Critique (`E1/E2`)** | Từ khóa `Concave`, `Choke`, `Flank`, `Pre-split`, `Splash`, `High Ground` | `/academy?tab=glossary&focus=term-{matched}` | **Minh họa hình học giao tranh SC2** — Giải thích tại sao dàn vòng cung thắng tụm cục trước sát thương lan. |

---

## PHẦN 4 — BẢN THIẾT KẾ CẤU TRÚC DỮ LIỆU HỌC TẬP (`academyKnowledge.ts`)

### 4.1. Nguyên tắc kiến trúc
1. **Tách biệt 100% Dữ liệu học thuật khỏi JSX:** `AcademyPage.tsx` hiện gánh cả `640 dòng` dữ liệu song ngữ inline lẫn giao diện. Toàn bộ tri thức tĩnh được rút sang `Web/client/src/data/academyKnowledge.ts`, giúp cả `AcademyPage.tsx`, `MatchDetailPage` (nút *"Học cách sửa lỗi này"*), và `ProfilePage` (`ActiveDrill` tooltip) dùng chung **một nguồn sự thật duy nhất (Single Source of Truth)** mà không phình bundle hay lặp chuỗi.
2. **Tương thích mượt với hệ thống i18n phẳng (`en.ts` / `vi.ts`):** Mọi trường văn bản hiển thị đều trỏ qua khóa kiểu chuỗi định danh `AcademyI18nKey` (`"academy.*"`), trong khi các thuật ngữ quốc tế bất biến (`canonicalTermEn`, `unitId`, `ArmorTag`) giữ nguyên chuẩn SC2.
3. **Patch-Resilient by Type System:** Interface `UnitRoleSpec` **cố ý không có** các trường `hp`, `dps`, `mineralCost`, `gasCost` hay `buildTimeSec` — khóa chặt từ tầng TypeScript để không ai vô tình hardcode thông số dễ lỗi thời khi Blizzard ra bản vá cân bằng.

---

### 4.2. Bộ TypeScript Interfaces Chuẩn (`Web/client/src/data/academyKnowledge.ts`)

```typescript
// Web/client/src/data/academyKnowledge.ts

export type AcademyTabId = "basics" | "races" | "matchups" | "glossary" | "roadmap";
export type PlayableRace = "Terran" | "Zerg" | "Protoss";
export type CanonicalMatchup = "TvZ" | "TvP" | "PvZ" | "TvT" | "ZvZ" | "PvP";
export type LearningStageId = "day1" | "bronze_gold" | "plat_diamond" | "master_plus";

export type ArmorOrCombatTag =
  | "Light"
  | "Armored"
  | "Biological"
  | "Mechanical"
  | "Psionic"
  | "Massive"
  | "Detector"
  | "CloakedOrBurrowed"
  | "SplashAoE";

export type GlossaryCategory =
  | "strategy_tempo"
  | "combat_micro"
  | "economy_map_defense";

/** Khớp 1-1 với Web/parser-service/app/schemas/{summary,ai_report}.py */
export type ParserFaultType =
  | "EARLY_SUPPLY_BLOCK"
  | "WORKER_IDLE_GAP"
  | "RESOURCE_FLOAT_SPIKE"
  | "LATE_EXPANSION"
  | "MACRO_MECHANIC_DROP";

export type ParserDrillMetricKey =
  | "workers_at_5m"
  | "workers_at_7m"
  | "supply_block_before_6m_sec"
  | "total_supply_block_sec"
  | "spending_quotient"
  | "avg_unspent_minerals_early"
  | "macro_mechanic_efficiency_pct";

export type ParserBadgeCode =
  | "CLEAN_SUPPLY"
  | "WORKER_ENGINE"
  | "ZERO_FLOAT"
  | "TRADE_MASTER"
  | "DRILL_PASSED";

export type ParserArchetypeCategory =
  | "macro"
  | "timing_attack"
  | "all_in"
  | "cheese"
  | "unclassified";

export type AcademyI18nKey = `academy.${string}`;

/** 1. Khái niệm nền tảng, thao tác điều khiển & giải thích chỉ số TZP.GG */
export interface AcademyConcept {
  id: string; // VD: "concept-supply-discipline", "concept-amove-vs-move"
  stage: LearningStageId;
  category: "core_loop" | "map_anatomy" | "day1_controls" | "tzp_metrics";
  titleKey: AcademyI18nKey;
  summaryKey: AcademyI18nKey;
  keyTakeawayKey: AcademyI18nKey;
  commonMistakeKey?: AcademyI18nKey;
  relatedGlossaryIds: string[];
  relatedMetrics?: ParserDrillMetricKey[];
}

/** 2. Định nghĩa hệ thống Tag Giáp & Thuộc tính (Nền tảng suy luận khắc chế) */
export interface ArmorTagSpec {
  tag: ArmorOrCombatTag;
  labelKey: AcademyI18nKey;
  ruleOfThumbKey: AcademyI18nKey;
  strongCounterUnits: string[]; // Tên chuẩn SC2: ["Immortal", "Marauder", "Siege Tank"]
}

/** 3. Vai trò & Khắc chế Binh chủng cốt lõi (100% Patch-Resilient: KHÔNG chứa HP/DPS/Cost) */
export interface UnitRoleSpec {
  id: string; // VD: "terran-marine", "protoss-immortal", "zerg-lurker"
  nameEn: string; // Luôn giữ tên chuẩn quốc tế: "Siege Tank", "High Templar"
  race: PlayableRace;
  tier: "early" | "mid" | "late" | "utility_detector";
  tags: ArmorOrCombatTag[];
  targetsAir: boolean;
  targetsGround: boolean;
  roleKey: AcademyI18nKey;
  strongAgainstTags: ArmorOrCombatTag[];
  softCounteredBy: string[];
  hardCounteredBy: string[];
  positioningTipKey: AcademyI18nKey;
}

/** 4. Hồ sơ Chủng tộc & Mô hình Vòng lặp Sản xuất */
export interface RaceGuideSpec {
  id: PlayableRace;
  productionModel: "continuous_queue_addons" | "larva_burst_waves" | "cooldown_warpin_tech";
  taglineKey: AcademyI18nKey;
  playstyleFitKey: AcademyI18nKey; // Giúp người mới trả lời: "Tôi hợp với tộc nào?"
  identityKey: AcademyI18nKey;
  macroLoopKey: AcademyI18nKey;
  strengthsKey: AcademyI18nKey;
  watchOutsKey: AcademyI18nKey;
  coreStructures: Array<{
    nameEn: string;
    roleKey: AcademyI18nKey;
  }>;
  coreUnits: UnitRoleSpec[];
  trackedMetrics: ParserDrillMetricKey[];
}

/** 5. Cẩm nang Nguyên lý 6 Kèo đấu & Dấu hiệu Scout Sống còn */
export interface MatchupBrief {
  id: CanonicalMatchup;
  aliases: string[]; // VD: TvP nhận cả ["TvP", "PvT"]
  tempoDynamicKey: AcademyI18nKey; // Ai thường chủ động ép nhịp vs ai mở rộng phòng thủ
  beginnerPlanSideAKey: AcademyI18nKey;
  beginnerPlanSideBKey: AcademyI18nKey;
  scoutingRedFlags: Array<{
    checkWindow: string; // VD: "01:45 - 02:15" (mốc chiến thuật bền vững, không phải chỉ số máu)
    observationKey: AcademyI18nKey; // VD: Không thấy mỏ Natural của đối phương
    immediateReactionKey: AcademyI18nKey; // VD: Ngừng mở mỏ 3, thêm Bunker / Shield Battery / Spine
  }>;
}

/** 6. Từ điển Thuật ngữ Song ngữ EN-VI Có Tìm Kiếm */
export interface GlossaryTerm {
  id: string; // VD: "term-concave", "term-spending-quotient"
  canonicalEn: string; // Giữ nguyên tiếng Anh chuẩn: "Concave", "Supply Block", "Wall-off"
  aliases: string[]; // Phục vụ ô Search & tự động bắt từ khóa trong báo cáo AI Coach
  category: GlossaryCategory;
  shortDefKey: AcademyI18nKey;
  inGameExampleKey: AcademyI18nKey;
  relatedConceptId?: string;
}

/** 7. Lộ trình Học Phân tầng (Zero-to-Hero Learning Path) */
export interface LearningStageSpec {
  id: LearningStageId;
  targetLeagues: string[]; // VD: ["Bronze", "Silver", "Gold"]
  titleKey: AcademyI18nKey;
  focusChecklistKeys: AcademyI18nKey[]; // 3 điều DUY NHẤT cần làm
  permissionToIgnoreKeys: AcademyI18nKey[]; // Những thứ ĐƯỢC PHÉP BỎ QUA để không ngợp
  recommendedDrills: ParserDrillMetricKey[];
  curatedVideoAnchor?: {
    creator: "ViBElol" | "PiG";
    url: string;
    isCurrentMeta: boolean;
    noteKey: AcademyI18nKey;
  };
}

/** 8. Cầu nối 2 chiều Match Detail / Profile <-> /academy */
export interface AcademyDeepLink {
  tab: AcademyTabId;
  focusId: string;
  ctaLabelKey: AcademyI18nKey;
  quickTipKey: AcademyI18nKey;
}

export interface MetricToAcademyMap {
  byFaultType: Record<ParserFaultType, AcademyDeepLink>;
  byMetricKey: Record<ParserDrillMetricKey, AcademyDeepLink>;
  byBadgeCode: Record<ParserBadgeCode, AcademyDeepLink>;
  byArchetype: Record<ParserArchetypeCategory, AcademyDeepLink>;
  resolveMatchupLink: (rawMatchup: string) => AcademyDeepLink | null;
}
```

---

### 4.3. Ví Dụ Minh Họa Liên Kết Dữ Liệu Với `en.ts` / `vi.ts` & Tạo Deep-Link Tự Động

```typescript
// 1. Trong Web/client/src/data/academyKnowledge.ts
export const SAMPLE_CONCEPT_SUPPLY: AcademyConcept = {
  id: "concept-supply-discipline",
  stage: "bronze_gold",
  category: "tzp_metrics",
  titleKey: "academy.concepts.supply.title",
  summaryKey: "academy.concepts.supply.summary",
  keyTakeawayKey: "academy.concepts.supply.takeaway",
  commonMistakeKey: "academy.concepts.supply.mistake",
  relatedGlossaryIds: ["term-supply-block", "term-macro-game"],
  relatedMetrics: ["supply_block_before_6m_sec", "total_supply_block_sec"],
};

export const METRIC_TO_ACADEMY_MAP: Pick<MetricToAcademyMap, "byFaultType"> = {
  byFaultType: {
    EARLY_SUPPLY_BLOCK: {
      tab: "basics",
      focusId: "concept-supply-discipline",
      ctaLabelKey: "academy.bridge.fixSupplyBlockCta",
      quickTipKey: "academy.bridge.fixSupplyBlockTip",
    },
    // ... WORKER_IDLE_GAP, RESOURCE_FLOAT_SPIKE, LATE_EXPANSION, MACRO_MECHANIC_DROP
  } as MetricToAcademyMap["byFaultType"],
};

export function buildAcademyHref(link: AcademyDeepLink, race?: PlayableRace): string {
  const params = new URLSearchParams({ tab: link.tab, focus: link.focusId });
  if (race) params.set("race", race);
  return `/academy?${params.toString()}`;
}

// 2. Trong Web/client/src/i18n/en.ts (và đối xứng 1-1 trong vi.ts)
export const academyEnSlice = {
  "academy.concepts.supply.title": "Pre-Building Supply (Zero-Stall Discipline)",
  "academy.concepts.supply.summary":
    "When current supply hits your cap (e.g. 46/46), every production building freezes until a new Depot, Overlord, or Pylon finishes.",
  "academy.concepts.supply.takeaway":
    "On 2+ bases, start your next supply structure whenever you have 6–8 headroom left.",
  "academy.concepts.supply.mistake":
    "Waiting until the red 'Additional Supply Required' alert appears — that guarantees an 18–21s freeze!",
  "academy.bridge.fixSupplyBlockCta": "Learn the 6-headroom Supply rule →",
  "academy.bridge.fixSupplyBlockTip":
    "Glance at top-right supply right after every worker/army production round.",
} as const;

// 3. Trong Web/client/src/i18n/vi.ts
export const academyViSlice = {
  "academy.concepts.supply.title": "Xây trước nhà Supply (Kỷ luật không nghẽn quân)",
  "academy.concepts.supply.summary":
    "Khi Supply chạm trần (VD: 46/46), toàn bộ nhà chính và nhà lính bị đóng băng cho đến khi Depot, Overlord hoặc Pylon mới xây xong.",
  "academy.concepts.supply.takeaway":
    "Từ khi có 2 mỏ trở lên, hãy đặt sẵn nhà Supply tiếp theo ngay khi còn trống 6–8 Supply.",
  "academy.concepts.supply.mistake":
    "Đợi báo động đỏ 'Additional Supply Required' mới bắt đầu xây — chắc chắn bị đứng hình sản xuất 18–21 giây!",
  "academy.bridge.fixSupplyBlockCta": "Học quy tắc chừa 6–8 Supply →",
  "academy.bridge.fixSupplyBlockTip":
    "Liếc góc phải trên màn hình ngay sau mỗi nhịp bấm đẻ dân và đẻ quân.",
} as const;
```

---

## PHẦN 5 — LỘ TRÌNH TRIỂN KHAI 3 MỨC (`P0` / `P1` / `P2`) SONG SONG PARSER & `/academy`

### MỨC `P0` — Làm Ngay (Quick Wins · Tác Động Cao Nhất · Rủi Ro Hồi Quy Bằng 0)
> Tận dụng tối đa luồng dữ liệu đang có sẵn, vá ngay các lỗi chấm oan phổ biến nhất và lấp đầy khoảng trống sống còn cho người mới bước vào `/academy`.

- **Nhánh `Web/parser-service`:**
  1. **Đồng bộ `unit_deaths` cho Tier 1 (`SC2-M00`):** Gắn pass đọc nhanh `SUnitDiedEvent` (lọc `m_killerPlayerId` để loại bỏ Drone/Baneling/Archon morph tự thân) + bảng giá công trình vào `_parse_with_zephyrus` để 100% trận có danh sách quân mất, thiệt hại dân từ Harass (`SC2-M11`) và điểm chết `(x, y)` trên Minimap `E1/E2`.
  2. **Trích xuất `SUpgradeEvent` (`SC2-M10`), Mốc hoàn thành mỏ (`SC2-M09`) & Tọa độ xây nhà phát hiện Proxy (`SC2-M18`, `SC2-M19`):** Vá lỗi gán nhầm `Zerg Safety Roach` thành `all_in` và lỗi gán nhầm `Defensive Cannon` thành `Cannon Rush Cheese` trong `archetype_detector.py`.
  3. **Tinh chỉnh công thức chấm điểm & AI Coach (`SC2-B01`, `SC2-B03`, `SC2-B06`, `SC2-B07`):**
     - Loại bỏ mẫu `supply_used >= 190` khi tính `SQ` (`extractor.py`).
     - Thêm `matchup_multipliers` cho 3 kèo Mirror (`ZvZ`, `PvP`, `TvT`) vào `benchmarks.json`.
     - Sửa điều kiện `detect_one_sided_match` để không chấm nhầm hai người mới `50 APM vs 48 APM` thành trận một chiều; khóa thời lượng tối thiểu `>= 300s` cho huy chương `CLEAN_SUPPLY` & `ZERO_FLOAT` (`badges.py`).
     - Bơm khối phân tầng sư phạm theo Rank (`Bronze–Gold` vs `Plat–Diamond` vs `Master+`) vào `coach.py:build_user_prompt` (vẫn khóa chặt `±5` điểm và đồng bộ `target_value`).
- **Nhánh `Web/client` (`/academy`):**
  1. Khởi tạo `Web/client/src/data/academyKnowledge.ts` + nhánh `academy.*` trong `en.ts` / `vi.ts` (tách dữ liệu khỏi JSX của `AcademyPage.tsx`).
  2. Lên sóng **Mảng 1 (Core Fundamentals đầy đủ)**: `Macro vs Micro` ("20 thắng 8"), quy tắc bão hòa **`16 khoáng + 6 gas`**, giải phẫu bản đồ (`Main/Natural/Third/Ramp/High Ground`), thao tác **`A-move` vs `Right-click` / `Control Groups`**, và bảng đọc hiểu 5 chỉ số của TZP.GG (`SQ`, `Supply Block`, `Unspent`, `Trade Ratio`, `Active Drill`).
  3. Lên sóng **Mảng 4 (Searchable Bilingual Glossary EN–VI)** với 36 thuật ngữ cốt lõi chia 3 nhóm và **Mảng 5 (Lộ trình 4 bậc từ Ngày 1 đến Master+)** kèm hộp *"Được phép bỏ qua"*.

---

### MỨC `P1` — Mở Rộng Cốt Lõi (Chiều Sâu 3 Chủng Tộc & Cầu Nối Học Tập Ngữ Cảnh)
> Đưa bộ phân tích chạm tới cơ chế đặc trưng từng tộc của StarCraft II và kết nối khép kín vòng lặp *"Đánh trận → Đọc lỗi trên báo cáo → Bấm 1 click học đúng bài sửa lỗi → Luyện Drill 3 trận"*.

- **Nhánh `Web/parser-service`:**
  1. **Bộ trích xuất Race-Specific Macro Mechanics cho cả 3 tier (`SC2-M01`..`SC2-M06`):**
     - *Terran:* Số lần thả `MULE` vs `Scan` vs `Supply Drop` & thời gian tồn năng lượng `Orbital Command`.
     - *Zerg:* Số chu kỳ nổ `3-Larva Inject`, thời gian `Larva Capping (>=3)` và số lượng/tốc độ lan `Creep Tumor`.
     - *Protoss:* Hiệu suất tiêu năng lượng `Chrono Boost`, độ trễ biến `Warp Gate` và chu kỳ rảnh `Warp Gate`.
  2. **Hiệu suất công suất nhà lính `Production Idle Time` (`SC2-M07`), Chu kỳ đẻ dân theo số nhà chính (`SC2-M08`), Bảo toàn đơn vị chủ lực (`SC2-M14`), Mất Overlord/Observer miễn phí (`SC2-M17`) & True `EAPM` (`SC2-M12`):** Chính thức kích hoạt 2 lỗi gốc `LATE_EXPANSION` và `MACRO_MECHANIC_DROP` trong `snowball_tracer.py`.
  3. **Tách cụm giao tranh theo Không-Thời gian (`SC2-B05`):** Phân tách chính xác các pha `Multi-prong Drop / Runby` và `Base Trade` khỏi giao tranh chính thay vì gộp chung tọa độ về giữa bản đồ.
- **Nhánh `Web/client` (`/academy` & `Match Detail`):**
  1. Lên sóng **Hệ thống 8 `Armor / Attribute Tags`** + **Ma trận 26 đơn vị quân cốt lõi của 3 tộc** (100% Patch-Resilient) và **Cẩm nang Nguyên lý 6 Kèo đấu (`TvZ`, `TvP`, `PvZ`, `TvT`, `ZvZ`, `PvP`)** kèm mốc `Scouting Red Flags`.
  2. Triển khai **Cầu nối 2 chiều (`METRIC_TO_ACADEMY_MAP`)**: Gắn hỗ trợ đọc query `?tab=...&focus=...` (tự cuộn và highlight thẻ bài học trên `/academy`) và gắn chip *"Học cách sửa lỗi này →"* / icon `?` trên `Match Detail` (`Root Cause`, `Benchmark`, `Badges`, `Archetype`) cũng như thẻ `Active Drill` ở `/profile`.

---

### MỨC `P2` — Chuyên Sâu Cấp Pro (`ROADMAP.md` / Pro-Tier Telemetry & Interactive Academy)
> Phục vụ nhóm người chơi Diamond – Grandmaster, HLV 1-1 (`/coaching`) và trải nghiệm học tương tác sâu.

- **Nhánh `Web/parser-service`:**
  1. **Phân tích nhịp Camera & Cơ học đa nhiệm `PAC Latency & Screens Per Minute` (`SC2-M13`):** Chạy có điều kiện (lazy/on-demand hoặc giới hạn ngân sách `<100ms`) trên `SCameraUpdateEvent` để chấm khả năng chuyển mắt tiền tuyến ↔ hậu phương cho học viên rank cao.
  2. **Kiểm toán Trinh sát Hậu kỳ `First Scout Timing` (`SC2-M16`):** Giải mã waypoint lệnh di chuyển vào vùng Main/Natural đối phương kết hợp sự kiện tử trận để chấm điểm thói quen soi bài phút `01:30–04:30`.
  3. **Kiểm toán Khắc chế Đội hình Tự động theo `Armor Tags` (`SC2-M15`):** Đối chiếu thành phần quân sống thực tế trước `E1/E2` với ma trận Tag giáp để AI Coach chỉ thẳng điểm mù xây dựng đội hình (VD: *"Phút 11:20 bạn đối đầu 3 Colossus + 4 High Templar bằng thuần Marine/Marauder nhưng có 0 Viking và 0 Ghost"*).
- **Nhánh `Web/client` (`/academy`):**
  1. **Trắc nghiệm chọn Chủng tộc & Bậc Lộ trình Tương tác ("Find Your Race & Stage"):** 4 câu hỏi nhanh gợi ý chủng tộc phù hợp + tự động đồng bộ bậc lộ trình `/academy` với `Macro Rank` và `Active Drill` hiện tại của người dùng đã đăng nhập.
  2. **Bộ giả lập Hỏi-Đáp Khắc chế theo Tag ("Counter Quiz / What Beats This?"):** Cho phép người mới chọn 1–2 đơn vị địch vừa làm họ thua trên Ladder (VD: `Siege Tank` hoặc `Dark Templar` hoặc `Lurker`) và xem ngay cách khắc chế bằng đúng chủng tộc của mình kèm dấu hiệu Scout sớm.

---

## PHẦN 6 — PHỤ LỤC BỔ SUNG & KHÓA LỖ HỔNG THỰC CHIẾN (ADDENDUM)

> Phụ lục này bổ sung các mảnh ghép thực chiến còn thiếu cho Phần 1–5 (chỉ số kinh tế Gas, kỷ luật phím tắt/`F2`, lọc đơn vị triệu hồi miễn phí, gắn nhãn độ tin cậy, cài đặt Ngày 0, sơ đồ cây công nghệ, quy luật giao tranh, tâm lý Ladder/Arcade, kiến trúc tách lazy-bundle cho i18n `/academy` và bản vá nén cho `AGENTS.md`) mà không làm phình số lượng tab giao diện (`5 tab` giữ nguyên).

---

### 6.1. Bổ Sung 3 Chỉ Số Telemetry Mới (`SC2-M20` → `SC2-M22`)

| Mã | Tên chỉ số | Tộc / Kèo | Giá trị nâng trình thực tế | Nguồn Event (`.SC2Replay`) & Lib | Độ khả thi & Độ trễ | Ưu tiên |
|---|---|---|---|---|---|---|
| **SC2-M20** | **Early Gas Float & Mineral-Gas Imbalance** (Trung bình Gas tồn `02:00–07:00` & thời gian tồn `>=350` Gas trong khi Khoáng `<200`) | Tất cả / Mọi kèo | Bắt đúng căn bệnh rất phổ biến ở rank Silver–Diamond: đóng 2–4 mỏ Gas quá sớm gây thắt cổ chai Khoáng (không đủ khoáng mở mỏ, xây Depot/Pylon/Gateway) trong khi Gas tồn hàng nghìn không tiêu được. | `NNet.Replay.Tracker.SPlayerStatsEvent` (`m_scoreValueVespeneCurrent`, `m_scoreValueMineralsCurrent`) — đã có sẵn trong `TelemetryPoint` của cả 3 tier. | **Chính xác 100%** · Thấp (`<5ms`) | **P0** |
| **SC2-M21** | **Control Group Discipline & `F2` (All-Army) Reliance Index** (Số nhóm điều khiển sử dụng đều đặn cho Nhà chính / Nhà lính / Quân + chỉ số ước lượng phụ thuộc nút `F2`) | Tất cả / Mọi kèo | Truy ra **nguyên nhân gốc thao tác** gây ra `WORKER_IDLE_GAP` (không gán nhà chính vào Control Group) và giải thích các pha thua ngược do bấm `F2` kéo mất quân bịt cửa (`Wall-off`) hoặc kéo `Observer`/`Overseer` về nhà. | `NNet.Game.SControlGroupUpdateEvent` (đếm số Control Group `0–9` được tạo/gọi `>=5` lần/trận — chuẩn 100%) + Heuristic trên `SSelectionDeltaEvent` (phát hiện các lần chọn đột ngột toàn bộ quân chiến đấu rải rác `>=2` cụm tọa độ xa nhau mà không qua recall Control Group). | **Control Group usage: Chính xác 100%** · **`F2` Index: Ước lượng gần đúng** (gắn nhãn `confidence: "estimated"`, sai số `±12%` với thao tác kéo hộp nhiều nhóm) · Trung bình (`25–45ms`) | **P1** |
| **SC2-M22** | **Core Upgrade Continuity Gap** (Độ trễ trung bình giữa lúc hoàn thành `+1/+1` và thời điểm bắt đầu `+2/+2` khi công trình yêu cầu `Armory`/`Twilight`/`Lair` đã hoàn tất) | Tất cả / Mọi kèo | Phân biệt người chơi nâng cấp đều mạch (`+1/+1` → `+2/+2` → `+3/+3`) với người bấm xong `+1` rồi quên bẵng nhà `Forge`/`Engineering Bay`/`Evolution Chamber` suốt 3–5 phút giữa trận. | `SUpgradeEvent` (mốc hoàn thành cấp `N`) đối chiếu thời điểm hoàn thành cấp `N+1` trừ thời lượng nghiên cứu chuẩn của cấp `N+1`, kết hợp `SUnitDoneEvent` của nhà mở khóa cấp tiếp theo. | **Chính xác 100%** (suy ngược thời điểm bấm chính xác khi nâng cấp hoàn tất, không bị nhiễu lệnh hủy) · Thấp (`<5ms`) | **P1** |

---

### 6.2. Khóa 4 Bẫy Kỹ Thuật & Điểm Mù Lý Thuyết Bổ Sung (`SC2-B08` → `SC2-B10` + Bộ Lọc `SC2-M00`)

#### Bộ lọc Bắt buộc cho `SC2-M00` — Loại Trừ Đơn Vị Triệu Hồi Miễn Phí & Thực Thể Nhiễu
Khi kích hoạt pass đọc `SUnitDiedEvent` ở Tier 1 (`zephyrus`) và chuẩn hóa Tier 2/3, ngoài việc kiểm tra `m_killerPlayerId == opp_pid` (lọc morph tự thân), **BẮT BUỘC** áp bộ lọc `NON_COMBAT_OR_FREE_SUMMON_UNITS` để tránh xả hàng trăm chấm rác lên 2D Minimap và làm sai lệch cụm giao tranh trong `snowball_tracer.py`:
- **Loại khỏi cả điểm chết Minimap lẫn cụm giao tranh (`0` giá trị):** `LocustMP`, `LocustMPFlying`, `Broodling`, `BroodlingEscort`, `AutoTurret`, `PointDefenseDrone`, `Changeling`, `ChangelingZealot`, `ChangelingMarine`, `ChangelingMarineShield`, `ChangelingZergling`, `ChangelingZerglingWings`, `Larva`, `Egg`, `BanelingCocoon`, `RavagerCocoon`, `LurkerMPEgg`, `BroodLordCocoon`, `AdeptPhaseShift`, `KD8Charge`, `DisruptorPhased`, `StasisWard`, `MULE`, `CreepTumor`, `CreepTumorBurrowed`, `CreepTumorQueen`, và mọi đơn vị có cờ `is_hallucination == True`.
- **Xử lý riêng cho `Interceptor` (`15` khoáng):** Không vẽ chấm tọa độ riêng lên Minimap (tránh che kín cụm `Carrier`), nhưng vẫn cộng dồn giá trị khoáng mất vào tổng `lost_value` của cụm giao tranh.

---

#### `SC2-B08` — Bẫy Gán Nhầm "Phòng Thủ Cheese/All-in" Thành "Người Đi All-in" (`SC2-M19` & `archetype_detector.py`)
- **Vị trí mã nguồn:** `Web/parser-service/app/analytics/archetype_detector.py` và `Web/parser-service/app/analytics/benchmark_loader.py`.
- **Tình huống gây chấm oan:** Khi triển khai `SC2-M19` (nhận diện cắt dân sớm `03:15–05:15` để dồn quân), nếu **đối thủ** đánh `12-Pool`, `Cannon Rush`, `Proxy 2-Rax` hoặc `1-Base All-in` trước, người chơi buộc phải dừng đẻ dân để xây phòng thủ và ra quân cứu nhà. Nếu chỉ nhìn đường cong dân của người chơi mà không đối chiếu chéo đối thủ, hệ thống sẽ gán nhầm người đang thủ nhà thành `"all_in"`.
- **Hướng tinh chỉnh cụ thể:**
  - Chạy phân loại cho **cả hai người chơi** trước khi chốt nhãn cuối (`player_archetype`, `opponent_archetype`).
  - Nếu người chơi cắt dân sớm (`02:30–05:15`) **NHƯNG** `opponent_archetype.category in {"cheese", "all_in"}` HOẶC người chơi bị địch giết `>= 4` dân trước `04:30` (`SC2-M11`), đổi nhãn sang **`"reactive_defense"`** (thuộc nhánh bối cảnh phòng thủ, không phải `all_in`).
  - Áp hệ số nới ngưỡng dân `0.78x` cho `workers_at_5m` và thông báo thẳng cho AI Coach: *"Người chơi đang phải chống bài đánh sớm từ đối thủ — ưu tiên nhận xét cách thủ nhà và nhịp phục hồi kinh tế sau khi đẩy lui, không phê bình việc cắt dân lúc bị công."*

---

#### `SC2-B09` — Gắn Nhãn Độ Tin Cậy Dữ Liệu (`Confidence Tiering`) Cho Chỉ Số Ước Lượng
- **Vị trí mã nguồn:** `Web/parser-service/app/schemas/summary.py`, `Web/packages/shared-types/src/ai-report.schema.ts`, `Web/client/src/components/coach/MatchDetailView.tsx`.
- **Tình huống gây mất uy tín sản phẩm:** Các lệnh từ `SCmdEvent` (như bấm `Chrono Boost`, `Scanner Sweep`, `Warp-in` hoặc heuristic `F2`) có thể bị người chơi spam click lúc chưa đủ năng lượng/ngoài tầm, dẫn tới sai số thực tế có thể lên tới `±8–12%` ở các trận giao tranh hỗn loạn. Nếu giao diện hiển thị con số cứng như *"Bạn bỏ lỡ đúng 4 lần Chrono"* mà người chơi xem lại replay thấy chỉ bỏ lỡ 2 lần, họ sẽ nghi ngờ toàn bộ bộ chấm điểm.
- **Hướng tinh chỉnh cụ thể:**
  - Mọi chỉ số mới trong `DeterministicSummary` đều mang siêu dữ liệu `confidence: "exact" | "estimated"`:
    - **`"exact"` (Khẳng định tuyệt đối):** `MULE count`, `3-Larva Inject bursts`, `Upgrade Timings`, `Expansion Timings`, `Harass Worker Kills`, `High-Value Unit Retention`, `Control Group Count`, `Early Gas Float`.
    - **`"estimated"` (Hiển thị kèm dấu `~` + tooltip giải thích giới hạn file `.SC2Replay`):** `OC Energy Banked %`, `Chrono Boost Efficiency %`, `Warp Gate Idle Ratio`, `Production Idle Time`, `First Scout Timing`, `PAC Latency`, `F2 Reliance Index`.
  - Bổ sung quy tắc vào `coach.py`: Với chỉ số `"estimated"`, AI Coach dùng ngôn ngữ khuynh hướng (*"ước tính khoảng..."*, *"có dấu hiệu..."*) thay vì phán định tuyệt đối.

---

#### `SC2-B10` — Tách Bạch "Quên Đẻ Dân" Với "Thủng Phòng Thủ Quấy Rối" Khi Đọc `workers_at_5m` / `workers_at_7m`
- **Vị trí mã nguồn:** `Web/parser-service/app/analytics/snowball_tracer.py` & `Web/parser-service/app/ai/coach.py`.
- **Tình huống gây tư vấn sai nguyên nhân:** Một người chơi có `Town-Hall Worker Duty Cycle >= 85%` (`SC2-M08`, bấm đẻ dân cực kỳ đều), nhưng bị `Oracle` / `Widow Mine Drop` / `Hellion` nướng mất `12` dân lúc `04:40` (`SC2-M11`). Kết quả mốc `workers_at_5m` chỉ còn `31/44` và AI Coach lại ra bài tập *"Hãy tập bấm đẻ dân đều hơn"* — hoàn toàn sai gốc bệnh!
- **Hướng tinh chỉnh cụ thể:**
  - Tính thêm `effective_workers_produced_5m = workers_at_5m + workers_killed_by_opp_before_5m`.
  - Nếu `workers_at_5m` thấp hơn chuẩn **NHƯNG** `workers_killed_by_opp_before_5m >= 6` và `effective_workers_produced_5m` đạt `>= 88%` chuẩn → đổi chẩn đoán nguyên nhân sang **`HARASS_DEFENSE_BREACH`** trong ngữ cảnh truyền cho `coach.py` (khuyên đặt `Spore Crawler` / `Missile Turret` / `Shield Battery` & đặt quân canh cửa mỏ đúng mốc `03:45–04:30` thay vì khuyên đẻ dân).

---

### 6.3. Bổ Sung 4 Mảng Kiến Thức Sống Còn Cho `/academy` (Đạt Chuẩn 10/10 Cho Người Chơi Mới)

> Toàn bộ 4 mảng dưới đây được lồng gọn vào **5 tab hiện hữu** (`basics`, `races`, `matchups`, `glossary`, `roadmap`) để giữ giao diện tinh gọn, không phát sinh thêm tab tràn màn hình.

#### Mảng 6 — Cài Đặt "Cứu Mạng" Ngày 0 (`Day-0 Client Setup`) & Cẩm Nang Cai Nút `F2` *(Đặt đầu Tab `basics` & Bậc 0 của `roadmap`)*
1. **Checklist 6 Cài đặt Bắt Buộc Trong Menu `Options` Của StarCraft II Trước Khi Chơi Trận Đầu:**
   - **TẮT `Simple Command Card` (`Options → Gameplay`):** *Quan trọng số 1!* Mặc định SC2 bật sẵn tùy chọn này và **ẩn hoàn toàn nút `Attack-Move (A)`, `Hold Position (H)`, `Patrol (P)`** trên bảng lệnh — nếu không tắt, người mới không thể thực hành bài học `A-move`.
   - **BẬT `Display Game Timer` (`Options → Gameplay`):** Hiện đồng hồ trận đấu góc trái trên để đối chiếu trực tiếp các mốc `02:00`, `05:00`, `07:00` của TZP.GG.
   - **BẬT `Display Build Grid`:** Hiện ô vuông xanh/đỏ trên mặt đất — bắt buộc phải có để xây tường bịt cửa (`Wall-off`) kín 100% không bị lọt Zergling.
   - **BẬT `Show Unit Life Bars` → `Always` (hoặc `Damaged`) & `Enable Enemy Unit Selection`:** Giúp nhìn thanh máu quân bị thương, thanh năng lượng `Orbital/Queen/Nexus`, và bấm vào công trình/quân địch để xem chúng đang nghiên cứu gì hay đang có nâng cấp `+1/+1` chưa.
   - **BẬT `Display Flyer Helper` → `Always`:** Kẻ vạch thẳng đứng từ đơn vị bay xuống mặt đất để tránh bắn trượt hoặc thả Drop sai vị trí.
   - **Lựa chọn Bố cục Phím tắt (`Grid` vs `Standard`) & `Control Group Steal`:**
     - Khuyên người chơi chuyển từ MOBA (LoL/Dota) cân nhắc chọn **`Grid`** (`Options → Hotkeys → Standard → Grid`): gom 100% phím lệnh vào lưới tay trái `QWER / ASDF / ZXCV` khớp đúng vị trí ô trên màn hình, học một lần chơi được cả 3 chủng tộc.
     - Giới thiệu phím **`Create Control Group and Take Away Units` (Steal)** để tách nhanh 1 nhóm quân đi thủ drop/chặn cửa mà không bị dính lại trong nhóm quân chính.
2. **Cẩm nang Cai Nghiện `F2 (Select All Army)`:**
   - *3 Tai họa chết người khi bấm `F2`:* (1) Kéo con `Zealot`/`Adept` đang giữ `Hold Position` ra khỏi khe tường `Wall-off` → Zergling tràn vào xóa sổ mỏ; (2) Kéo toàn bộ `Observer` / `Overseer` đang soi nhà địch quay về nhà → mù hoàn toàn bản đồ; (3) Kéo luôn nhóm quân đang đứng canh Drop ở mỏ 3 chạy ra giữa bản đồ.
   - *Lộ trình 3 bước cai `F2`:* (1) Đổi nút `Select All Army` sang phím xa (VD: `F9` hoặc bỏ gán phím trong 10 trận); (2) Tạo phản xạ **`Shift + 1`** ngay khoảnh khắc triệu hồi `Warp-in` hoặc kéo hộp quân mới đẻ ở điểm tập kết (`Rally Point`); (3) Chỉ dùng nút gom quân trên thanh UI đúng 1 tình huống duy nhất: tìm lại một đơn vị lẻ bị kẹt ở góc bản đồ.

---

#### Mảng 7 — Sơ Đồ Cây Công Nghệ Tối Giản 3 Nhánh Cho Mỗi Tộc (`Simplified Tech Trees`) *(Đặt trong Tab `races`, bên trên Ma trận 26 đơn vị)*
Trình bày dưới dạng 3 luồng mũi tên ngang rút gọn (không ghi giá tiền/thời gian cứng) kèm vị trí nhà nâng cấp `+1/+1` và nguồn `Detector`:
- **Terran:**
  - *Nhánh Bio:* `Supply Depot` → `Barracks` (`Marine`, `Reaper`) + `Tech Lab` (`Marauder`, `Stim/Combat Shield`) → `Ghost Academy` (`Ghost`).
  - *Nhánh Mech:* `Barracks` → `Factory` (`Hellion/Hellbat`, `Widow Mine`, `Siege Tank`, `Cyclone`) → `Armory` (`Thor`, mở khóa nâng cấp `+2/+2` & Mech Upgrades).
  - *Nhánh Air & Hỗ trợ:* `Factory` → `Starport` (`Medivac`, `Viking`, `Liberator`, `Banshee`, **`Raven [Detector]`**) → `Fusion Core` (`Battlecruiser`).
  - *Nâng cấp Bio & Phòng thủ:* `Engineering Bay` (`+1/+1 Bio`, `Missile Turret [Detector]`).
- **Zerg:**
  - *Bậc 1 (`Hatchery`):* `Spawning Pool` (`Zergling`, `Queen`, `Spine/Spore Crawler [Detector]`) → `Baneling Nest` (`Baneling`) | `Roach Warren` (`Roach`, `Ravager`).
  - *Bậc 2 (`Lair` — mở khóa **`Overseer [Detector]`** & `+2/+2`):* `Hydralisk Den` (`Hydralisk`) → `Lurker Den` (`Lurker`) | `Spire` (`Mutalisk`, `Corruptor`) | `Infestation Pit` (`Infestor`, `Swarm Host`).
  - *Bậc 3 (`Hive` — mở khóa `+3/+3`):* `Viper` (không cần nhà riêng) | `Ultralisk Cavern` (`Ultralisk`) | `Greater Spire` (`Brood Lord`).
  - *Nâng cấp quân đất:* `Evolution Chamber` (`+1/+1` Melee/Missile/Carapace).
- **Protoss:**
  - *Nhánh Bộ binh (`Gateway`):* `Pylon` → `Gateway` (`Zealot`) → `Cybernetics Core` (`Stalker`, `Adept`, `Sentry`, nâng cấp `Warp Gate` & Air Upgrades) → `Twilight Council` (`Charge`, `Blink`, `Glaives`) → `Templar Archives` (`High Templar`, `Archon`) / `Dark Shrine` (`Dark Templar`).
  - *Nhánh Cơ giới (`Robotics`):* `Cybernetics Core` → `Robotics Facility` (**`Observer [Detector]`**, `Warp Prism`, `Immortal`) → `Robotics Bay` (`Colossus`, `Disruptor`).
  - *Nhánh Không quân (`Stargate`):* `Cybernetics Core` → `Stargate` (`Oracle [Detector bằng Revelation]`, `Phoenix`, `Void Ray`) → `Fleet Beacon` (`Carrier`, `Tempest`).
  - *Nâng cấp bộ binh & Phòng thủ:* `Forge` (`+1/+1` Ground/Shield, `Photon Cannon [Detector]`) · `Shield Battery` (cần `Cybernetics Core`).

---

#### Mảng 8 — 4 Quy Luật Giao Tranh Thực Chiến Người Mới Hay Chết Oan *(Đặt trong Tab `basics` mục `combat_essentials`)*
1. **Bẫy `Spellcaster Walk-in`:** Các đơn vị phép thuật chủ lực (`High Templar`, `Viper`, `Infestor`, `Raven`, `Ghost`) có tầm đánh rất ngắn hoặc không có đòn đánh thường. Nếu gộp chung vào nhóm `1` rồi bấm `A-move`, chúng sẽ **tự động đi bộ xuyên lên tuyến đầu để bị bắn hạ đầu tiên** trước khi kịp tung phép! *Cách xử lý chuẩn:* Gán Spellcaster sang nhóm `2` riêng, hoặc cho `Follow` (chuột phải) một đơn vị bắn xa đứng tuyến sau.
2. **Bản chất Sức mạnh Nâng cấp `+1/+1` (Breakpoints):** Nâng cấp `+1` tạo chênh lệch khổng lồ ở các đơn vị bắn nhanh/tốc độ đánh cao (`Marine`, `Zergling`, `Zealot`) vì thay đổi số phát bắn/chém cần thiết để hạ gục đối thủ (`Breakpoints`), đồng thời `+1 Armor` giúp giảm trực tiếp sát thương mỗi viên đạn từ đơn vị bắn nhanh của địch. *Nguyên tắc thực chiến:* Không chủ động lao vào giao tranh tổng nếu bị thua đối thủ `>= 2` bậc nâng cấp; luôn bấm nâng cấp kế tiếp ngay khi bậc trước vừa xong (`SC2-M22`).
3. **Lỗi `Overkill` & Khi nào mới nên `Focus Fire`:** Bấm chuột phải dồn 20 `Stalker` hoặc 6 `Siege Tank` bắn vào đúng 1 con `Zergling` làm lãng phí 90% sát thương dư thừa (`Overkill`) và khiến quân đứng chen chúc không bắn. Chỉ dùng `Focus Fire` vào **mục tiêu giá trị cao / mối đe dọa AoE** (`Baneling`, `Medivac`, `Warp Prism`, `Colossus`, `Lurker`, `Siege Tank`), còn lại để `A-move` tự dàn hỏa lực.
4. **Điểm Tập Kết (`Rally Point`) & Lợi Thế Sân Nhà (`Defender's Advantage`):** Quân phòng thủ xuất hiện ngay tại chiến trường nên luôn được tiếp viện nhanh hơn quân đi công. Tuyệt đối **không đặt `Rally Point` của nhà lính thẳng vào giữa nhà địch** (khiến quân mới sinh ra chạy lẻ tẻ từng con một đi hiến mạng — lỗi *Trickling in*); luôn gom quân tại điểm tập kết an toàn gần cửa mỏ rồi mới di chuyển cả cụm.

---

#### Mảng 9 — Tâm Lý Leo Rank (`Ladder Anxiety`) & 4 Map Arcade Luyện Tập Miễn Phí *(Đặt trong Tab `roadmap`)*
1. **Vượt qua `Ladder Anxiety` (Áp lực bấm nút Play 1v1):**
   - Hiểu cơ chế ghép trận MMR: Hệ thống luôn kéo tỷ lệ thắng của mọi người chơi (kể cả Grandmaster) về quanh mốc **~50%** — thua trận không phải là thất bại mà là nguồn dữ liệu để TZP.GG chỉ ra đúng 1 lỗi cần sửa.
   - Quy tắc **Unranked + Drill Mindset**: Khi đang luyện `Active Drill` 3 trận mới, hãy chọn chế độ **Unranked** (vẫn ghép đúng trình độ thật nhưng không hiện điểm MMR tăng/giảm) và tự thưởng cho bản thân mỗi khi **đạt mục tiêu Drill** kể cả khi trận đó thua!
2. **4 Map Custom / Arcade Miễn Phí Kinh Điển Ngay Trong Client SC2 (`Custom → Arcade`):**
   - **`LOTV Unit Tester Online`:** Thử nghiệm trực tiếp ma trận khắc chế Tag giáp, sức mạnh `+1/+1` và sự khác biệt giữa đội hình cụm cục vs `Concave`.
   - **`SALT` / `EMBOT` (Build Order Practice Mod):** Tập chạy 5 phút đầu mở bài (đẻ dân + không kẹt Supply) với phím reset trận tức thì trong 1 giây.
   - **`Starcraft Master` (Chính chủ Blizzard):** 30 màn giải đố micro ngắn gọn giúp làm quen `Stutter-step`, `Focus Fire`, `High Ground` và `Pre-split` không áp lực.
   - **`Darglein's Multitasking Trainer` / `Minute Micro`:** Dành cho bậc `Platinum → Master` rèn kỹ năng vừa điều khiển quân tiền tuyến vừa không quên đẻ dân/Inject ở nhà.

---

### 6.4. Tối Ưu Kiến Trúc Bundle & i18n Cho `/academy` (Bổ Sung Cho Phần 4)

> Thay vì nhồi 450–550 chuỗi học thuật của 26 đơn vị, 6 kèo đấu, 36 thuật ngữ, 3 cây công nghệ và hướng dẫn Ngày 0 vào 2 file gốc `en.ts` / `vi.ts` (làm nặng bundle khởi động cho cả `/profile` và `/matches`), tách riêng tầng từ điển Academy theo cơ chế **Lazy Dictionary Split**:

1. **Cấu trúc file i18n 2 tầng:**
   - **Tầng Core (nhẹ — nằm trong `en.ts` & `vi.ts`, ~25–30 key):** Chỉ chứa nhãn nút điều hướng (`nav.academy`), tiêu đề/nhãn CTA ngắn của `academy.bridge.*` (để các chip *"Học cách sửa lỗi này →"* trên `MatchDetailPage` và `ProfilePage` hiện tức thì `0ms` không cần đợi tải thêm file).
   - **Tầng Deep Knowledge (lazy-load — tách ra `Web/client/src/i18n/academy.en.ts` & `Web/client/src/i18n/academy.vi.ts`):** Chứa toàn bộ nội dung bài học, 26 đơn vị, 6 kèo đấu, 36+ thuật ngữ, 6 cài đặt Ngày 0, 3 cây công nghệ và 4 map Arcade; nạp bất đồng bộ qua `import()` khi người dùng mở `/academy` hoặc bấm mở ngăn kéo tra cứu nhanh trên `Match Detail`.
2. **Mở rộng `Web/client/scripts/verify_i18n.ts`:**
   - Kiểm tra đối xứng 100% key cho **cả 2 cặp**: `(en.ts ↔ vi.ts)` **VÀ** `(academy.en.ts ↔ academy.vi.ts)`.
   - Quét tự động toàn bộ `AcademyI18nKey` đang được tham chiếu trong `Web/client/src/data/academyKnowledge.ts` để xác nhận **0 key mồ côi / 0 key thiếu bản dịch**.
3. **Interface TypeScript bổ sung vào `Web/client/src/data/academyKnowledge.ts`:**

```typescript
/** Bổ sung cho Phần 4.2 — Cài đặt Ngày 0, Cây công nghệ, Map Arcade & Độ tin cậy Telemetry */

export type MetricConfidenceTier = "exact" | "estimated";

export interface ClientSettingSpec {
  id: string; // VD: "setting-disable-simple-command-card"
  menuPathEn: string; // VD: "Options → Gameplay"
  settingNameEn: string; // Luôn giữ tên tiếng Anh khớp 100% menu game SC2
  recommendedState: "ON" | "OFF" | "ALWAYS" | "OPTIONAL";
  priority: "critical_day0" | "recommended";
  whyItMattersKey: AcademyI18nKey;
}

export interface TechTreeNodeSpec {
  structureEn: string; // VD: "Cybernetics Core"
  unlocksUnitsEn: string[]; // VD: ["Stalker", "Adept", "Sentry"]
  unlocksKeyNoteKey?: AcademyI18nKey; // VD: "Mở khóa Warp Gate & Air Upgrades"
  providesDetection?: boolean;
}

export interface RaceTechTreeSpec {
  race: PlayableRace;
  branches: Array<{
    branchId: string;
    labelKey: AcademyI18nKey; // VD: "Nhánh Bio", "Nhánh Mech", "Nhánh Air"
    steps: TechTreeNodeSpec[];
  }>;
  upgradeHubEn: string; // VD: "Engineering Bay / Armory"
  detectorSourcesEn: string[]; // VD: ["Orbital Scan", "Missile Turret", "Raven"]
}

export interface ArcadeDrillMapSpec {
  id: string;
  exactArcadeNameEn: string; // Tên tìm chính xác trong tab Custom → Arcade
  targetStages: LearningStageId[];
  purposeKey: AcademyI18nKey;
  howToPracticeKey: AcademyI18nKey;
}
```

4. **Bổ sung ánh xạ vào `METRIC_TO_ACADEMY_MAP` (Cầu nối 2 chiều):**
   - `EARLY_GAS_FLOAT` (`SC2-M20`) → `/academy?tab=basics&focus=concept-saturation-and-bases`
   - `HARASS_DEFENSE_BREACH` (`SC2-B10`) → `/academy?tab=matchups&focus=matchup-{canonical}`
   - `CONTROL_GROUP_F2_RELIANCE` (`SC2-M21`) → `/academy?tab=basics&focus=concept-day0-setup-and-f2`
   - `UPGRADE_CONTINUITY_GAP` (`SC2-M22`) → `/academy?tab=basics&focus=concept-combat-essentials`

---

### 6.5. Đồng Bộ Phụ Lục Vào Lộ Trình 3 Mức (`P0` / `P1` / `P2`)

- **Gộp vào `P0` (Làm ngay cùng Phần 5 — P0):**
  - *Parser:* Bộ lọc `NON_COMBAT_OR_FREE_SUMMON_UNITS` khi mở `SC2-M00`; thêm `SC2-M20` (`Early Gas Float`); sửa bẫy phòng thủ Cheese (`SC2-B08`), tách lỗi Harass vs quên đẻ dân (`SC2-B10`), và gắn cờ `confidence: "exact" | "estimated"` (`SC2-B09`).
  - *Client (`/academy`):* Tách ngay `academy.en.ts` / `academy.vi.ts` lazy-load + mở rộng `verify_i18n.ts`; đưa **Checklist 6 cài đặt Ngày 0 (tắt `Simple Command Card`), cẩm nang cai `F2`, 4 quy luật giao tranh và tâm lý Ladder + 4 map Arcade** vào luôn đợt `P0`.
- **Gộp vào `P1` (Mở rộng cốt lõi):**
  - *Parser:* Thêm `SC2-M21` (`Control Group Discipline` + heuristic `F2`) và `SC2-M22` (`Core Upgrade Continuity Gap`).
  - *Client (`/academy`):* Lên sóng **Sơ đồ Cây công nghệ 3 nhánh** cho Terran/Zerg/Protoss đặt ngay trên Ma trận 26 đơn vị ở Tab `races`, cộng thêm 4 deep-link cầu nối mới trong `METRIC_TO_ACADEMY_MAP`.
- **Giữ nguyên ở `P2` (Pro-tier / `ROADMAP.md`):** Trắc nghiệm chọn tộc/bậc, Counter Quiz tương tác, `PAC Latency` (`SC2-M13`), `First Scout Timing` (`SC2-M16`), và `Composition Counter Mismatch` (`SC2-M15`).

---

### 6.6. Bản Vá Rút Gọn Đề Xuất Cho `AGENTS.md` (Giữ Ngưỡng `<= 120 Dòng / ~3–4 KB` Chống Đốt Token Nền)

> **Lưu ý triển khai:** Sau khi hoàn tất các đợt sửa lỗi hiện hành trong `development_TPZ.GG_plan.md`, ghép khối bất biến nén dưới đây vào `AGENTS.md` (không chép bảng chi tiết để bảo vệ KV Cache và tiết kiệm quota mỗi lượt chat):

```markdown
## SC2 Domain & Academy Invariants (Audit v2)
- **Parser & Scoring:**
  - Giữ nguyên bất biến: `22.4 loops/s`, `Overall = Avg(Macro, Micro)`, khóa điểm AI `±5`, 100% hậu kỳ (Warden-safe).
  - `SUnitDiedEvent` ở cả 3 tier phải lọc `m_killerPlayerId == opp_pid` và bỏ `NON_COMBAT_OR_FREE_SUMMON_UNITS` (`Locust`, `Broodling`, `AutoTurret`, `Changeling`, `Larva`, `Egg`, `Hallucination`; `Interceptor` chỉ cộng giá trị, không vẽ chấm Minimap).
  - `SQ` chỉ tính trên mẫu `supply_used < 190`; kèo Mirror (`ZvZ`/`PvP`/`TvT`) áp `matchup_multipliers`; không gán `one_sided_match` cho 2 người mới cùng APM thấp (`opp < 55` phải kèm `player >= opp + 30` hoặc `>= 1.55x`).
  - Phân loại lối chơi phải đối chiếu 2 phía (cắt dân chống Cheese/All-in → `reactive_defense`, không gán `all_in`); tách bạch quên đẻ dân với `HARASS_DEFENSE_BREACH`.
  - Mọi chỉ số mới gắn `confidence: "exact" | "estimated"`; AI Coach (`coach.py`) khóa `COACHING_PEDAGOGY_TIER` theo Rank (Bronze–Gold chỉ sửa gốc Macro, cấm khuyên micro phức tạp).
- **Academy & i18n:**
  - **Patch-Resilient:** Cấm hardcode HP, DPS, giá khoáng/gas hay build time vào `UnitRoleSpec` / nội dung `/academy`.
  - **Lazy i18n Split:** Dữ liệu `/academy` nằm tách ở `src/data/academyKnowledge.ts` và từ điển tách riêng `src/i18n/academy.{en,vi}.ts` (lazy-load). `en.ts`/`vi.ts` chỉ giữ key core & `academy.bridge.*`.
  - Mọi sửa đổi UI/Academy phải vượt qua `verify_i18n.ts` (kiểm tra đối xứng 100% cả 2 cặp core + academy và 0 key mồ côi).

## Agent Quota & Context Discipline (Bắt buộc)
- **Đọc tối thiểu & Đọc gom:** Chỉ đọc các file được chỉ định trong prompt (Allowlist); gom lệnh đọc song song trong 1–2 lượt đầu.
- **Không đọc nguyên file i18n lớn:** Dùng `grep` hoặc đọc đúng dải dòng khi sửa `en.ts`/`vi.ts`; với nội dung học viện chỉ làm việc trên `academy.{en,vi}.ts`.
- **Cấm quét lan & Cấm refactor ngoài phạm vi:** Không đụng sang module khác; không tự chạy build/test ở phiên `READ-ONLY`.
- **1 Phiên = 1 Model = 1 Đầu việc:** Không đổi model hay Thinking tier giữa chừng (tránh mất KV Cache tăng 10x chi phí token). Kết thúc mỗi bước bằng đánh dấu `[DONE]` vào file kế hoạch.
```


[DONE] P0-A
[DONE] P0-B
[DONE] P0-C

[DONE] P0-D
