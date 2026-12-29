import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { authorize } from "../security/authorization.js";
import { redisClient } from "../db/redis.js";

export function registerRedisTools(server: McpServer) {

  server.registerTool(
    "redis_get_user_cache",
    {
      description: "Get cached user data from Redis using a user UUID",
      inputSchema: z.object({
        userId: z.string().uuid()
      })
    },
    async ({ userId }) => {
      try {
        authorize("users:read");
        const key = `cache:user:${userId}`;

        const value = await redisClient.get(key);

        return {
          content: [{
            type: "text",
            text: value ?? "Cache miss: key does not exist"
          }]
        };

      }catch (error) {
        console.error("Redis read failed:", error);

            return {
                isError: true,
                content: [{
                    type: "text",
                    text: "Redis read failed"
                }]
            };
        }
    }
  );

  server.registerTool(
    "redis_get_user_cache_ttl",
    {
      description: "Get the remaining TTL of a user's Redis cache",
      inputSchema: z.object({
        userId: z.string().uuid()
      })
    },
    async ({ userId }) => {
      try {
        authorize("users:read");
        const key = `cache:user:${userId}`;

        const ttl = await redisClient.ttl(key);

        let status: string;

        if (ttl === -2) {
          status = "Key does not exist";
        } else if (ttl === -1) {
          status = "Key exists without expiration";
        } else {
          status = `${ttl} seconds remaining`;
        }

        return {
          content: [{
            type: "text",
            text: status
          }]
        };

      }catch (error) {
        console.error("Redis read failed:", error);

            return {
                isError: true,
                content: [{
                    type: "text",
                    text: "Redis read failed"
                }]
            };
        }
    }
  );
}