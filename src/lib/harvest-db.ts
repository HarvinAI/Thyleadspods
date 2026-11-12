import mongoose from "mongoose";

type Holder = { conn: mongoose.Connection | null; promise: Promise<mongoose.Connection> | null };

const cached = (global as unknown as { harvestDb?: Holder }).harvestDb ?? { conn: null, promise: null };
(global as unknown as { harvestDb: Holder }).harvestDb = cached;

export function harvestDbConfigured(): boolean {
  return !!(process.env.HARVEST_MONGO_URI || "").trim();
}

export async function connectHarvestDB(): Promise<mongoose.Connection> {
  if (cached.conn) return cached.conn;
  const uri = (process.env.HARVEST_MONGO_URI || "").trim();
  if (!uri) throw new Error("HARVEST_MONGO_URI is not defined in environment variables");
  if (!cached.promise) {
    cached.promise = mongoose.createConnection(uri, {
      maxPoolSize: 10,
      minPoolSize: 1,
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45000,
      maxIdleTimeMS: 60000,
      compressors: ["zlib"],
    }).asPromise();
  }
  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    throw e;
  }
  return cached.conn;
}
