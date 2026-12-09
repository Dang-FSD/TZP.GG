# TZP.GG Desktop App (Electron + TypeScript)

Ứng dụng Desktop chuẩn OP.GG dành cho StarCraft II tích hợp đầy đủ:
- Giao diện Web TZP.GG Dark Esports (thu nhỏ gọn xuống Windows System Tray).
- **Warden-Safe SC2 Live Poller** (`localhost:6119/ui` & `/game`): `IDLE` → `LOADING` → `IN_GAME_PASSIVE` (im lặng 100%) → `POST_GAME`.
- **Replay Folder Watcher + Quét đồng bộ hàng loạt**: tự dò thư mục `Documents\StarCraft II\...` & `OneDrive\Documents\StarCraft II\...`, tự upload trận mới vừa đánh và hỗ trợ bấm **"Quét thư mục Replay trên máy"** ngay trên trang `/profile`.
- **Mở trực tiếp file `.SC2Replay` xem trong StarCraft II**: mở ngay file trên ổ cứng hoặc tự tải file từ link chia sẻ `/r/:shareId` về cache tạm rồi khởi chạy thẳng StarCraft II.

## Khởi chạy trên Windows

```powershell
cd C:\Vscode\TZP.GG\App\desktop
npm install
npm start
```
