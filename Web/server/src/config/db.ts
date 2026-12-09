import mongoose from "mongoose";
import { env } from "./env.js";

let dbConnected = false;

export function isDbConnected(): boolean {
  return dbConnected && mongoose.connection.readyState === 1;
}

function redactMongoUri(uri: string): string {
  return uri.replace(/(mongodb(?:\+srv)?:\/\/[^:/@]+:)[^@]+(@)/i, "$1***$2");
}

export async function connectDatabase(): Promise<boolean> {
  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
    });
    dbConnected = true;
    console.log(`[TZP.GG] Connected to MongoDB: ${redactMongoUri(env.MONGODB_URI)}`);
    return true;
  } catch (err) {
    dbConnected = false;
    console.warn(
      "[TZP.GG] MongoDB unavailable — running in degraded demo-ready mode. Start MongoDB (`docker compose up -d mongodb`) for persistence.",
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
