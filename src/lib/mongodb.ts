import mongoose from "mongoose";

const cached = (global as unknown as { mongoose?: { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null } }).mongoose ?? { conn: null, promise: null };
(global as unknown as { mongoose: typeof cached }).mongoose = cached;

export async function connectDB() {
  if (cached.conn) return cached.conn;
  const uri = process.env.MONGO_URI;
  if (!uri) {
    throw new Error("MONGO_URI is not defined in environment variables");
  }
  if (!cached.promise) {
    cached.promise = mongoose.connect(uri, {
      maxPoolSize: 50,
      minPoolSize: 5,
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45000,
      maxIdleTimeMS: 60000,
      compressors: ["zlib"],
    });
  }
  try {
    cached.conn = await cached.promise;
  } catch (e) {
    // Forget a failed attempt so the next request tries again.
    //
    // The promise was cached whatever its outcome, so one bad moment — a replica set
    // mid-election, a network hiccup during startup — was remembered forever: every later
    // request re-awaited the same rejected promise and got the same error without any
    // connection being attempted. The instance never recovered, and nothing about it
    // looked broken from the outside except that it answered 500 to everything.
    //
    // It showed up as a process serving exactly half of all requests: two instances behind
    // one URL, one healthy, one poisoned at boot, alternating.
    cached.promise = null;
    throw e;
  }
  return cached.conn;
}
