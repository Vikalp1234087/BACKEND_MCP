import { createClient, type RedisClientType } from "redis";
import dotenv from "dotenv";

dotenv.config();

export const redisClient: RedisClientType = createClient({
  url: process.env.REDIS_URL?.toString() || "redis://localhost:6379"
});

redisClient.on("error", (err) => {
  console.error("Redis error:", err);
});

export async function connectRedis() {
  if (!redisClient.isOpen) {
    await redisClient.connect();
  }
}