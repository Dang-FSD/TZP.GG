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

function sanitizeKeyToPath(objectKey: string): string {
  const safeName = objectKey.replace(/[^a-zA-Z0-9._/-]/g, "_").replace(/\.\./g, "_");
  return path.join(LOCAL_UPLOADS_DIR, safeName);
}

class LocalDiskStorageAdapter implements StorageAdapter {
  mode = "local" as const;

  async getPresignedPutUrl(objectKey: string): Promise<string> {
    const expires = Date.now() + 5 * 60 * 1000;
    const sig = signLocalUrl(objectKey, expires);
    const params = new URLSearchParams({ key: objectKey, expires: String(expires), sig });
    return `${env.PUBLIC_API_URL}/api/v1/storage/local/upload?${params.toString()}`;
  }

  async getPresignedGetUrl(objectKey: string, downloadFilename?: string): Promise<string> {
    const expires = Date.now() + 10 * 60 * 1000;
    const sig = signLocalUrl(objectKey, expires);
    const params = new URLSearchParams({
      key: objectKey,
      expires: String(expires),
      sig,
      ...(downloadFilename ? { filename: downloadFilename } : {}),
    });
    return `${env.PUBLIC_API_URL}/api/v1/storage/local/download?${params.toString()}`;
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
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig.padEnd(expected.length, "0").slice(0, expected.length)));
  }
}

class CloudflareR2StorageAdapter implements StorageAdapter {
  mode = "r2" as const;
  private client: S3Client;

  constructor() {
    this.client = new S3Client({
      region: "auto",
      endpoint: env.R2_ENDPOINT,
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      },
    });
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
      ResponseContentDisposition: downloadFilename
        ? `attachment; filename="${downloadFilename}"`
        : undefined,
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
