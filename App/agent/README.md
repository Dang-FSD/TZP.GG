# TZP.GG Local Desktop Agent (`App/agent`)

Ứng dụng nền siêu nhẹ (< 15 MB RAM) viết bằng **Go + Systray + fsnotify + Windows DPAPI**, tuân thủ **Warden-Safe 100%**:
- **Không** đọc RAM / process memory, **không** inject DLL / DirectX overlay.
- Chỉ poll **Official SC2 Client API** (`http://localhost:6119/ui` & `/game`) mỗi `1.5s` theo State Machine `IDLE -> LOADING -> IN_GAME_PASSIVE -> POST_GAME` (im lặng 100% khi đang thi đấu).
- Tự động dò thư mục `Documents\StarCraft II\Accounts\...\Replays\Multiplayer` và `OneDrive\Documents\...` (hoặc cấu hình `--replay-dir`), chờ file ổn định 2 giây -> băm `SHA-256` -> tự upload lên TZP.GG.

## 1. Build & Test (yêu cầu Go 1.22+)
```powershell
cd c:\Vscode\TZP.GG\App\agent
go mod tidy
go test -v ./...
.\build\build-windows.ps1
```

## 2. Ghép nối máy tính bằng mã 6 ký tự
1. Mở trang `http://localhost:5173/devices` trên trình duyệt -> bấm **"Kết nối máy tính"** để lấy mã 6 ký tự (hết hạn sau 5 phút).
2. Chạy lệnh ghép nối (có thể kèm `--replay-dir` nếu dùng OneDrive):
```powershell
.\dist\tzp-agent-cli.exe pair --code ABC123 --server http://localhost:4000
# Nếu dùng OneDrive:
# .\dist\tzp-agent-cli.exe pair --code ABC123 --server http://localhost:4000 --replay-dir "C:\Users\OS\OneDrive\Documents\StarCraft II\Accounts\...\Replays\Multiplayer"
```
Token sẽ được mã hóa bằng **Windows DPAPI** (`CryptProtectData`) gắn với tài khoản Windows hiện tại.

## 3. Chạy ngầm dưới Windows System Tray
```powershell
.\dist\tzp-agent.exe
```
Bấm chuột phải vào biểu tượng **TZP.GG** ở khay hệ thống để xem trạng thái kết nối, mở Dashboard / Live Hub, tạm dừng Auto-Upload hoặc thoát.
