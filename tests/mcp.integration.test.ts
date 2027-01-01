import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import "dotenv/config";
import { Pool } from "pg";
import { createClient } from "redis";
import {
  responseText,
  startMcpServer,
  StdioMcpClient,
  stopServer,
  waitForPostgres,
} from "./helpers/mcp-test-helpers.js";

test("MCP tools integrate with PostgreSQL and Redis over stdio", async () => {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing from .env");
  }
  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
  const postgres = new Pool({ connectionString: databaseUrl });
  const redis = createClient({ url: redisUrl });
  redis.on("error", () => {});

  let child: ReturnType<typeof startMcpServer> | undefined;
  let fixtureId: string | undefined;
  let cacheKey: string | undefined;

  try {
    await Promise.all([waitForPostgres(postgres), redis.connect()]);

    fixtureId = randomUUID();
    const suffix = fixtureId.slice(0, 8);
    const fixtureName = `MCP integration ${suffix}`;
    const fixtureEmail = `mcp-integration-${suffix}@example.test`;
    cacheKey = `cache:user:${fixtureId}`;
    const cacheValue = JSON.stringify({ id: fixtureId, name: fixtureName });

    await postgres.query(
      "INSERT INTO users (id, name, email) VALUES ($1, $2, $3)",
      [fixtureId, fixtureName, fixtureEmail],
    );
    await redis.set(cacheKey, cacheValue, { EX: 120 });

    child = startMcpServer(databaseUrl, redisUrl, true);
    const client = new StdioMcpClient(child);
    await client.initialize();

    const listed = await client.request("tools/list");
    assert.ok(listed.result);
    const tools = listed.result.tools as Array<{ name: string }>;
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      [
        "postgres_delete_user",
        "postgres_find_user",
        "postgres_get_user",
        "postgres_list_users",
        "postgres_update_user",
        "redis_get_user_cache",
        "redis_get_user_cache_ttl",
      ].sort(),
    );

    const found = await client.callTool("postgres_get_user", { userId: fixtureId });
    const user = JSON.parse(responseText(found)) as { id: string; email: string };
    assert.equal(user.id, fixtureId);
    assert.equal(user.email, fixtureEmail);

    const listedUsers = await client.callTool("postgres_list_users", { limit: 100, offset: 0 });
    const userList = JSON.parse(responseText(listedUsers)) as Array<{ id: string }>;
    assert.ok(userList.some((entry) => entry.id === fixtureId));

    const searched = await client.callTool("postgres_find_user", { name: fixtureName });
    const matches = JSON.parse(responseText(searched)) as Array<{ id: string }>;
    assert.ok(matches.some((entry) => entry.id === fixtureId));

    const cached = await client.callTool("redis_get_user_cache", { userId: fixtureId });
    assert.equal(responseText(cached), cacheValue);

    const ttl = await client.callTool("redis_get_user_cache_ttl", { userId: fixtureId });
    assert.match(responseText(ttl), /seconds remaining/);

    const updatedName = `${fixtureName} updated`;
    const updated = await client.callTool("postgres_update_user", {
      userId: fixtureId,
      name: updatedName,
    });
    const updatedUser = JSON.parse(responseText(updated)) as { id: string; name: string };
    assert.equal(updatedUser.id, fixtureId);
    assert.equal(updatedUser.name, updatedName);

    const missingCache = await client.callTool("redis_get_user_cache", {
      userId: "00000000-0000-4000-8000-000000000002",
    });
    assert.equal(responseText(missingCache), "Cache miss: key does not exist");

    const missingUser = await client.callTool("postgres_get_user", {
      userId: "00000000-0000-4000-8000-000000000003",
    });
    assert.equal(missingUser.isError, true);
    assert.equal(responseText(missingUser), "User not found");

    const deleted = await client.callTool("postgres_delete_user", {
      userId: fixtureId,
      confirm: true,
    });
    const deletedUser = JSON.parse(responseText(deleted)) as { id: string };
    assert.equal(deletedUser.id, fixtureId);

    const deletedUserLookup = await client.callTool("postgres_get_user", { userId: fixtureId });
    assert.equal(deletedUserLookup.isError, true);
    assert.equal(responseText(deletedUserLookup), "User not found");
  } finally {
    if (child) await stopServer(child);
    if (cacheKey && redis.isOpen) await redis.del(cacheKey);
    if (fixtureId) await postgres.query("DELETE FROM users WHERE id = $1", [fixtureId]);
    if (redis.isOpen) await redis.quit();
    await postgres.end();
  }
});
