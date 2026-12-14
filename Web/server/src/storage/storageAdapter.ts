import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env, hasR2Config } from "../config/env.js";

const LOCAL_UPLOADS_DIR = path.resolve(process.cwd(), "uploads");

export interface StorageAdapter {
  mode: "r2" | "local";
  getPresignedPutUrl(objectKey: string, contentType?: string): Promise<string>;
  getPresignedGetUrl(objectKey: string, downloadFilename?: string): Promise<string>;
  readBuffer(objectKey: string): Promise<Buffer>;
  saveBuffer(objectKey: string, data: Buffer, contentType?: string): Promise<void>;
  saveLocalBuffer(objectKey: string, data: Buffer): Promise<void>;
  verifyLocalSignature(objectKey: string, expires: string, sig: string): boolean;
}

function signLocalUrl(objectKey: string, expiresMs: number): string {
  return crypto
    .createHmac("sha256", env.JWT_SECRET)
    .update(`${objectKey}:${expiresMs}`)
    .digest("hex");
}

/** Fixed-length safe HMAC comparison (timingSafeEqual throws on length mismatch). */
function safeTimingSafeEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Clean a client-supplied filename for Content-Disposition (strip quotes / path traversal). */
export function sanitizeFilename(filename: string | undefined | null): string {
  const raw = String(filename ?? "").trim();
  if (!raw) return "match.SC2Replay";
  // Neutralize CR/LF and path separators before taking the basename
  const cleaned = raw.replace(/[\r\n]+/g, " ").replace(/\\/g, "/");
  const base = path.basename(cleaned.replace(/"/g, "'")).trim();
  if (!base || base === "." || base === "..") return "match.SC2Replay";
  return base;
}

function sanitizeKeyToPath(objectKey: string): string {
  const safeName = objectKey.replace(/[^a-zA-Z0-9._/-]/g, "_").replace(/\.\./g, "_");
  return path.join(LOCAL_UPLOADS_DIR, safeName);
}

function getLocalPublicApiUrl(): string {
  return String(env.PUBLIC_API_URL || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/^(https?:\/\/)localhost(?=[:/]|$)/i, "$1127.0.0.1");
}

class LocalDiskStorageAdapter implements StorageAdapter {
  mode = "local" as const;

  async getPresignedPutUrl(objectKey: string): Promise<string> {
    const expires = Date.now() + 5 * 60 * 1000;
    const sig = signLocalUrl(objectKey, expires);
    const params = new URLSearchParams({ key: objectKey, expires: String(expires), sig });
    return `${getLocalPublicApiUrl()}/api/v1/storage/local/upload?${params.toString()}`;
  }

  async getPresignedGetUrl(objectKey: string, downloadFilename?: string): Promise<string> {
    const expires = Date.now() + 10 * 60 * 1000;
    const sig = signLocalUrl(objectKey, expires);
    const params = new URLSearchParams({
      key: objectKey,
      expires: String(expires),
      sig,
      ...(downloadFilename ? { filename: sanitizeFilename(downloadFilename) } : {}),
    });
    return `${getLocalPublicApiUrl()}/api/v1/storage/local/download?${params.toString()}`;
  }

  async saveBuffer(objectKey: string, data: Buffer): Promise<void> {
    await this.saveLocalBuffer(objectKey, data);
  }

  async saveLocalBuffer(objectKey: string, data: Buffer): Promise<void> {
    const targetPath = sanitizeKeyToPath(objectKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, data);
  }

  async readBuffer(objectKey: string): Promise<Buffer> {
    const targetPath = sanitizeKeyToPath(objectKey);
    return fs.readFile(targetPath);
  }

  verifyLocalSignature(objectKey: string, expires: string, sig: string): boolean {
    const expNum = Number(expires);
    if (!Number.isFinite(expNum) || Date.now() > expNum) return false;
    const expected = signLocalUrl(objectKey, expNum);
    const expectedBuf = Buffer.from(expected, "utf-8");
    const sigBuf = Buffer.from(String(sig ?? ""), "utf-8");
    if (expectedBuf.length !== sigBuf.length) return false;
    return safeTimingSafeEqual(expectedBuf, sigBuf);
  }
}

export function buildS3ClientConfig(overrides?: {
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}) {
  const region = (overrides?.region ?? env.R2_REGION ?? "").trim() || "auto";
  return {
    region,
    endpoint: overrides?.endpoint ?? env.R2_ENDPOINT,
    // Required for Supabase Storage S3 (/storage/v1/s3 path prefix) and supported by Cloudflare R2
    forcePathStyle: true,
    credentials: {
      accessKeyId: overrides?.accessKeyId ?? env.R2_ACCESS_KEY_ID,
      secretAccessKey: overrides?.secretAccessKey ?? env.R2_SECRET_ACCESS_KEY,
    },
  };
}

class CloudflareR2StorageAdapter implements StorageAdapter {
  mode = "r2" as const;
  private client: S3Client;

  constructor() {
    this.client = new S3Client(buildS3ClientConfig());
  }

  async getPresignedPutUrl(objectKey: string, contentType = "application/octet-stream"): Promise<string> {
    const cmd = new PutObjectCommand({
      Bucket: env.R2_BUCKET,
      Key: objectKey,
      ContentType: contentType,
    });
    return getSignedUrl(this.client, cmd, { expiresIn: 300 });
  }

  async getPresignedGetUrl(objectKey: string, downloadFilename?: string): Promise<string> {
    const cmd = new GetObjectCommand({
      Bucket: env.R2_BUCKET,
      Key: objectKey,
      ResponseContentDisposition: downloadFilename ? `attachment; filename="${sanitizeFilename(downloadFilename)}"` : undefined,
    });
    return getSignedUrl(this.client, cmd, { expiresIn: 600 });
  }

  async readBuffer(objectKey: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: objectKey }),
    );
    const bytes = await res.Body?.transformToByteArray();
    if (!bytes) throw new Error(`Empty R2 object for key ${objectKey}`);
    return Buffer.from(bytes);
  }

  async saveBuffer(
    objectKey: string,
    data: Buffer,
    contentType = "application/octet-stream",
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: env.R2_BUCKET,
        Key: objectKey,
        Body: data,
        ContentType: contentType,
      }),
    );
  }

  async saveLocalBuffer(): Promise<void> {
    throw new Error("saveLocalBuffer is only available in local storage mode.");
  }

  verifyLocalSignature(): boolean {
    return false;
  }
}

export const storageAdapter: StorageAdapter = hasR2Config
  ? new CloudflareR2StorageAdapter()
  : new LocalDiskStorageAdapter();
