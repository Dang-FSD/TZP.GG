# TZP.GG — Phase 2 Web App MVP

Monorepo gồm 4 thành phần:
- `packages/shared-types`: Zod schemas & TypeScript DTOs dùng chung.
- `parser-service`: Python 3.12 FastAPI stateless (3-Tier Parser `22.4` loops/s + 3-Layer Pipeline + Constructive Gemini AI Coach).
- `server`: Node.js Express + TypeScript + Mongoose + Socket.io (không dùng Redis/BullMQ, tự fallback sang Local Disk `./uploads` nếu chưa cấu hình R2).
- `client`: React 19 + Vite + TailwindCSS v4 + Apache ECharts (Linked Crosshair).

## Khởi chạy Local (3 bước)

### 1. Cài đặt & Kiểm chứng
```powershell
# Python Parser Service
cd c:\Vscode\TZP.GG\Web\parser-service
uv run pytest -v
uv run ruff check app tests scripts

# Web Monorepo (shared-types + server + client)
cd c:\Vscode\TZP.GG\Web
npm install
npm run typecheck
npm run build
```

### 2. Bật hạ tầng & Cấu hình `.env`
```powershell
# (Tùy chọn) Bật MongoDB local qua Docker — nếu chưa bật, Live Demo Report & Scouting vẫn chạy được ngay!
cd c:\Vscode\TZP.GG\Web
docker compose up -d mongodb

# Copy .env cho server & parser-service
Copy-Item server\.env.example server\.env
Copy-Item parser-service\.env.example parser-service\.env
# Điền GEMINI_API_KEY vào parser-service\.env
```

### 3. Chạy 3 tiến trình Dev (3 tab PowerShell)
```powershell
# Tab 1: Python Parser & AI Coach Service (port 8001)
cd c:\Vscode\TZP.GG\Web\parser-service
uv run uvicorn app.main:app --reload --port 8001

# Tab 2: Node.js Core Backend + Socket.io (port 4000)
cd c:\Vscode\TZP.GG\Web
npm run dev:server

# Tab 3: React Frontend (port 5173)
cd c:\Vscode\TZP.GG\Web
npm run dev:client
```

Mở trình duyệt tại `http://localhost:5173` — bạn có thể bấm ngay **"Xem trận mẫu (Live Demo Report)"** để xem biểu đồ ECharts đồng bộ và thẻ **Điểm sáng trận đấu (Key Strengths)** mà không cần đăng ký, hoặc nhập tên SC2 và kéo-thả file `.SC2Replay` thật!
