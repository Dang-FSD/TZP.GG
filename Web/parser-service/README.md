# TZP.GG — Parser & Stateless AI Coach Service (Phase 1)

Python 3.12 + FastAPI stateless microservice for **TZP.GG** that decodes `.SC2Replay` files via a **3-Tier Patch-Resilient Parser** (`zephyrus-sc2-parser` $\rightarrow$ `sc2reader` $\rightarrow$ direct `s2protocol`), locked strictly to **StarCraft II Faster speed (`22.4` loops/sec)**, executes the **3-Layer Anti-Hallucination Pipeline** (3–8 KB JSON), and generates bilingual (`vi` / `en`) structured reports via **Gemini API**.

## Quickstart

```powershell
cd Web/parser-service
uv sync
Copy-Item .env.example .env
# Edit .env and set GEMINI_API_KEY
```

### 1. Test trực tiếp trên file `.SC2Replay` thật bằng CLI

```powershell
# Chỉ chạy Parser 3 tầng + 3-Layer Deterministic Summary (miễn phí, không cần API key)
uv run python -m app.cli_test "C:\path\to\match.SC2Replay" --player "TenTrongGame" --locale vi

# Chạy đầy đủ kèm Gemini AI Coach tiếng Việt hoặc tiếng Anh
uv run python -m app.cli_test "C:\path\to\match.SC2Replay" --player "TenTrongGame" --locale vi --with-ai
uv run python -m app.cli_test "C:\path\to\match.SC2Replay" --player "TenTrongGame" --locale en --with-ai
```

### 2. Chạy FastAPI Microservice

```powershell
uv run uvicorn app.main:app --reload --port 8001
```

- Health check: `GET http://localhost:8001/health`
- Parse & Analyze (Stateless): `POST http://localhost:8001/internal/parse` (`X-Internal-Secret`)
- Coach from Summary JSON (Stateless, đổi ngôn ngữ `vi`/`en` không cần parse lại): `POST http://localhost:8001/internal/coach`

### 3. Chạy Automated Tests & Lint

```powershell
uv run pytest -v
uv run ruff check app tests scripts
```
