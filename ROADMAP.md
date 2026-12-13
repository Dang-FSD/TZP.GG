# TZP.GG — Roadmap

> Nguồn: `development_TPZ.GG_plan.md` (Pha 2 — Nhóm B, Pha 3 Đợt 4). Các tính năng
> ở đây là **big features** ngoài phạm vi 4 đợt sửa lỗi; chỉ bắt đầu khi Nhóm A
> (A1 Write-Stability Guard, A2 Session Recap, A3 Post-Game Badges) đã ổn định.

---

## Nhóm B — Big Features

### B1. "Bóng ma phong độ đỉnh" (Personal Best Ghost Overlay)

- Vẽ chồng đường cong dân / quân / tiền tồn của **trận tốt nhất của chính người chơi**
  cùng kèo đấu (matchup) lên biểu đồ ECharts của trận hiện tại.
- Đánh dấu mốc lệch lớn nhất giữa hai đường cong, ví dụ:
  "chậm hơn bản tốt nhất 6 dân ở 04:30".
- Dữ liệu: lấy từ các `deterministicSummary` + telemetry đã lưu (chỉ dữ liệu của
  chính người dùng), không tốn token AI — hoàn toàn deterministic.
- Việc cần làm khi triển khai: chọn "trận tốt nhất" theo `Overall` trong cùng
  matchup + cùng map (hoặc cùng matchup nếu khác map), căn chỉnh timeline theo
  mốc giây Faster (22.4 loops/s), thêm series "ghost" vào `LinkedTelemetryCharts`
  với tooltip song ngữ.

### B2. Theo dõi độ ổn định build order & bản đồ nhiệt thói quen (chỉ dữ liệu của chính bạn)

- So sánh mốc nhà/mỏ (build-order landmarks) của các trận cùng lối đánh để chấm
  "độ ổn định build" theo thời gian.
- Heatmap thời điểm các lỗi gốc lặp lại — ví dụ: 70% số trận kẹt Supply quanh
  02:40–03:10.
- Từ heatmap tự sinh chuỗi bài tập (drill) theo tuần nhắm vào khung giờ lỗi lặp
  lại nhiều nhất, thay vì một drill cố định.
- Việc cần làm khi triển khai: gom `layer3_snowball_analysis.earliest_root_faults`
  theo bucket 30s trên toàn bộ lịch sử của người dùng, hiển thị ở `/profile`
  (hoặc `/coaching`), và nối vào drill tracker nguyên tử hiện có.

---

## Tech Debt

Các mục dưới đây **chưa được xử lý trong Đợt 4 (Desktop)** vì thuộc module/phạm vi
khác theo khóa phạm vi của từng đợt — ghi lại để không bị thất lạc:

| Mã | Nội dung còn nợ | Thuộc module |
|---|---|---|
| DSK-P13 | Soi đối thủ luôn dùng region của profile đầu tiên (`AuthContext.tsx`) → bỏ sót đối thủ EU/KR. Cần lấy region từ profile/trận đang xem. | Web client |
| DSK-L02 (phần client) | `AuthContext.tsx` đồng bộ `tzp_locale`/`tzp_token`: phía desktop main đã xếp hàng chờ popup sẵn sàng và retry, nhưng phía client vẫn cần lắng nghe `storage` event để popup biết ngay khi đăng nhập/đổi ngôn ngữ. | Web client |
| DSK-P09 (phần UI) | Popup `/live` phía client: main process đã đặt popup ở màn hình chứa con trỏ chuột (hoặc màn hình cấu hình từ `/devices`) với chiều cao 260px; phía client vẫn cần đảm bảo nội dung AI Practice/tiếng Việt không bị cắt trong khung 260px. | Web client |
| SRV-L08 (một dòng) | `Web/server/src/index.ts` route `/api/v1/demo/match` vẫn mặc định `vi` khi thiếu `locale` (`en` chỉ khi truyền tường minh) — lệch với mặc định `en` đã thống nhất ở `demoMatchData.ts`/`replayRoutes.ts`. File này ngoài phạm vi sửa của Đợt 4. | Web server |
| Go agent parity | `App/agent` (Go + Systray) chưa có các luật mới của Electron poller/watcher: debounce lỗi, giữ popup 3–2–1, Write-Stability Guard A1, hàng đợi retry bền vững. Cần port khi có đợt riêng cho agent. | App/agent |
| Cấu hình màn hình popup | Main process đã nhận `popupDisplayId` qua `tzp:set-player-context`, nhưng UI chọn màn hình trên trang `/devices` (Web client) chưa gửi giá trị này — hiện tại popup luôn theo con trỏ chuột. | Web client |

### Gợi ý mở rộng tiếp theo

- **Watcher đệ quy:** `ReplayFolderWatcher` hiện chỉ watch thư mục lá `Replays/Multiplayer` đã khám phá; cân nhắc watch đệ quy cho các thư mục tùy chỉnh lồng nhau khi người dùng chọn thư mục gốc.
- **Tray session sâu hơn:** tray hiện hiển thị số trận sau trận + số replay đã tải trong phiên và `⏳ N replay đang chờ gửi`; có thể bổ sung chuỗi thắng/thua của phiên khi server trả đủ dữ liệu qua socket.
- **Poller replay-tự-động:** tự động tải lên cả replay xem lại (`isReplay`) nếu người dùng bật tùy chọn riêng — hiện tại bị loại trừ tuyệt đối để không bật popup khi mở replay thủ công.
