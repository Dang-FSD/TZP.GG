import http from "node:http";
import zlib from "node:zlib";
import cors from "cors";
import express from "express";
import { connectDatabase, isDbConnected } from "./config/db.js";
import { env, hasBnetOAuthConfig } from "./config/env.js";
import { agentRouter } from "./modules/agent/agentRoutes.js";
import { authRouter } from "./modules/auth/authRoutes.js";
import { coachingRouter } from "./modules/coaching/coachingRoutes.js";
import { getDemoMatchDetail } from "./modules/demo/demoMatchData.js";
import { profileRouter } from "./modules/profile/profileRoutes.js";
import { checkParserHealth, wakeParserServiceNonBlocking } from "./modules/replays/parserClient.js";
import { replayRouter } from "./modules/replays/replayRoutes.js";
import { scoutingRouter } from "./modules/scouting/scoutingRoutes.js";
import { initSocketGateway } from "./realtime/socket.js";
import { sanitizeFilename, storageAdapter } from "./storage/storageAdapter.js";

const app = express();
const httpServer = http.createServer(app);

const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        origin === env.CLIENT_ORIGIN ||
        (env.NODE_ENV !== "production" && LOCAL_DEV_ORIGIN_RE.test(origin))
      ) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  }),
);

// Raw binary upload route for Local Disk storage fallback (before JSON body parser)
app.put(
  "/api/v1/storage/local/upload",
  express.raw({ type: "*/*", limit: "25mb" }),
  async (req, res) => {
    if (storageAdapter.mode !== "local") {
      res.status(404).json({ error: "LOCAL_STORAGE_DISABLED" });
      return;
    }
    const key = String(req.query.key || "");
    const expires = String(req.query.expires || "");
    const sig = String(req.query.sig || "");
    if (!key || !storageAdapter.verifyLocalSignature(key, expires, sig)) {
      res.status(403).json({ error: "INVALID_UPLOAD_SIGNATURE" });
      return;
    }
    const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || "");
    if (bodyBuf.length < 512) {
      res.status(400).json({ error: "EMPTY_REPLAY_BUFFER" });
      return;
    }
    await storageAdapter.saveLocalBuffer(key, bodyBuf);
    res.status(200).json({ uploaded: true, bytes: bodyBuf.length });
  },
);

app.get("/api/v1/storage/local/download", async (req, res) => {
  if (storageAdapter.mode !== "local") {
    res.status(404).json({ error: "LOCAL_STORAGE_DISABLED" });
    return;
  }
  const key = String(req.query.key || "");
  const expires = String(req.query.expires || "");
  const sig = String(req.query.sig || "");
  const filename = sanitizeFilename(String(req.query.filename || ""));
  if (!key || !storageAdapter.verifyLocalSignature(key, expires, sig)) {
    res.status(403).json({ error: "INVALID_DOWNLOAD_SIGNATURE" });
    return;
  }
  try {
    const data = await storageAdapter.readBuffer(key);
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(data);
  } catch (err) {
    console.warn(
      "[TZP.GG Storage] Local download failed for key:",
      key,
      err instanceof Error ? err.message : err,
    );
    res.status(404).json({ error: "FILE_NOT_FOUND" });
  }
});

app.use(express.json({ limit: "2mb" }));

/** Lightweight zero-dependency Gzip compression for JSON API responses >= 1 KB. */
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (!acceptEncoding.includes("gzip")) {
    next();
    return;
  }
  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const serialized = JSON.stringify(body);
    if (!serialized || serialized.length < 1024) {
      return origJson(body);
    }
    // Compress asynchronously (zlib stream) so the event loop is never blocked
    void (async () => {
      try {
        const gzip = zlib.createGzip();
        const chunks: Buffer[] = [];
        await new Promise<void>((resolve, reject) => {
          gzip.on("data", (chunk: Buffer) => chunks.push(chunk));
          gzip.on("error", reject);
          gzip.on("end", () => resolve());
          gzip.end(serialized);
        });
        const compressed = Buffer.concat(chunks);
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Encoding", "gzip");
        res.setHeader("Vary", "Accept-Encoding");
        res.setHeader("Content-Length", String(compressed.length));
        res.send(compressed);
      } catch (err) {
        // Compression failed -> fall back to the uncompressed JSON response
        console.warn(
          "[TZP.GG HTTP] Gzip compression failed, falling back to plain JSON:",
          err instanceof Error ? err.message : err,
        );
        origJson(body);
      }
    })();
    return res;
  }) as typeof res.json;
  next();
});

/**
 * Dual Cold-Start Wake-up endpoint:
 * Immediately fires a non-blocking GET /health to Python `parser-service` so both
 * free-tier services wake up in parallel when a player opens the Upload page.
 */
app.get("/api/v1/health", async (req, res) => {
  wakeParserServiceNonBlocking();
  const deepCheck = req.query.deep === "true";
  const parser = deepCheck ? await checkParserHealth() : { reachable: null };
  res.json({
    brand: "TZP.GG",
    status: "ok",
    dbConnected: isDbConnected(),
    storageMode: storageAdapter.mode,
    bnetOAuthEnabled: hasBnetOAuthConfig,
    parserWakeupTriggered: true,
    parser,
    timestamp: new Date().toISOString(),
  });
});

/** Public Live Demo Report (zero auth, works even without MongoDB/Gemini configured) */
app.get("/api/v1/demo/match", (req, res) => {
  const locale = req.query.locale === "en" ? "en" : "vi";
  res.json(getDemoMatchDetail(locale));
});

app.use("/api/v1/auth", authRouter);
app.use("/api/v1/agent", agentRouter);
app.use("/api/v1/profile", profileRouter);
app.use("/api/v1/coaching", coachingRouter);
app.use("/api/v1", replayRouter);
app.use("/api/v1/scouting", scoutingRouter);

/** Bot/Crawler OpenGraph entry (`/r/:shareId`) forwarding directly to dynamic OG metadata */
app.get("/r/:shareId", (req, res) => {
  res.redirect(302, `/api/v1/share/${encodeURIComponent(req.params.shareId)}/og`);
});

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error("[TZP.GG API Error]", err);
    res.status(500).json({
      error: "INTERNAL_SERVER_ERROR",
      message: err instanceof Error ? err.message : "Unexpected server error",
    });
  },
);

initSocketGateway(httpServer);

async function bootstrap() {
  await connectDatabase();
  httpServer.listen(env.PORT, () => {
    console.log(
      `[TZP.GG] Core Server listening on http://localhost:${env.PORT} (storage=${storageAdapter.mode})`,
    );
  });
}

bootstrap();
