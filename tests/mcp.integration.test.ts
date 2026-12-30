import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import "dotenv/config";
import { Pool } from "pg";
import { createClient } from "redis";

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
};

class StdioMcpClient {
  private nextId = 1;
  private readonly pending = new Map<number, {
    resolve: (response: JsonRpcResponse) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }>();
  private readonly stderr: string[] = [];

  constructor(private readonly child: ChildProcessWithoutNullStreams) {
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      let message: JsonRpcResponse;
      try {
        message = JSON.parse(line) as JsonRpcResponse;
      } catch {
        this.rejectAll(new Error(`MCP server wrote invalid JSON: ${line}`));
        return;
      }

      if (typeof message.id !== "number") return;
      const waiter = this.pending.get(message.id);
      if (!waiter) return;
      clearTimeout(waiter.timeout);
      this.pending.delete(message.id);
      waiter.resolve(message);
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => this.stderr.push(chunk));
    child.on("error", (error) => this.rejectAll(error));
    child.on("exit", (code, signal) => {
      this.rejectAll(new Error(
        `MCP server exited (code=${code}, signal=${signal}). ${this.stderr.join("")}`,
      ));
    });
  }

  request(method: string, params: Record<string, unknown> = {}): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    const response = new Promise<JsonRpcResponse>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for MCP response to ${method}. ${this.stderr.join("")}`));
      }, 10_000);
      this.pending.set(id, { resolve, reject, timeout });
    });

    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return response;
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  async initialize(): Promise<void> {
    const response = await this.request("initialize", {
      protocolVersion: "2026-07-28",
      capabilities: {},
      clientInfo: { name: "backend-mcp-integration-test", version: "1.0.0" },
    });
    assert.ok(response.result, response.error?.message ?? "MCP initialize failed");
    this.notify("notifications/initialized");
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const response = await this.request("tools/call", { name, arguments: args });
    assert.ok(response.result, response.error?.message ?? `MCP tool call failed: ${name}`);
    return response.result;
  }

  private rejectAll(error: Error): void {
    for (const waiter of this.pending.values()) {
      clearTimeout(waiter.timeout);
      waiter.reject(error);
    }
    this.pending.clear();
  }
}

function responseText(result: Record<string, unknown>): string {
  const content = result.content;
  assert.ok(Array.isArray(content), "MCP result should contain content blocks");
  const textBlock = content.find((block) =>
    typeof block === "object" && block !== null && "text" in block,
  ) as { text: string } | undefined;
  assert.ok(textBlock, "MCP result should contain a text block");
  return textBlock.text;
}

async function waitForPostgres(postgres: Pool): Promise<void> {
  const deadline = Date.now() + 30_000;
  let lastError: unknown;

  while (Date.now() < deadline) {
    try {
      await postgres.query("SELECT 1");
      return;
    } catch (error) {
      lastError = error;
      await delay(500);
    }
  }

  throw new Error("PostgreSQL did not become ready for integration tests", {
    cause: lastError,
  });
}

test("MCP tools integrate with PostgreSQL and Redis over stdio", async () => {
  const databaseUrl = process.env.DATABASE_URL
    ?? "postgresql://postgres:localdevpassword@localhost:5433/backend_mcp";
  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6380";
  const postgres = new Pool({ connectionString: databaseUrl });
  const redis = createClient({ url: redisUrl });
  redis.on("error", () => {});

  let child: ChildProcessWithoutNullStreams | undefined;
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

    child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        NODE_ENV: "development",
        MCP_DEV_USER_ID: process.env.MCP_DEV_USER_ID
          ?? "00000000-0000-4000-8000-000000000001",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const client = new StdioMcpClient(child);
    await client.initialize();

    const listed = await client.request("tools/list");
    assert.ok(listed.result);
    const tools = listed.result.tools as Array<{ name: string }>;
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      [
        "postgres_find_user",
        "postgres_get_user",
        "postgres_list_users",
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

    const missingCache = await client.callTool("redis_get_user_cache", {
      userId: "00000000-0000-4000-8000-000000000002",
    });
    assert.equal(responseText(missingCache), "Cache miss: key does not exist");

    const missingUser = await client.callTool("postgres_get_user", {
      userId: "00000000-0000-4000-8000-000000000003",
    });
    assert.equal(missingUser.isError, true);
    assert.equal(responseText(missingUser), "User not found");
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await Promise.race([once(child, "exit"), delay(2_000)]);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
    if (cacheKey && redis.isOpen) await redis.del(cacheKey);
    if (fixtureId) await postgres.query("DELETE FROM users WHERE id = $1", [fixtureId]);
    if (redis.isOpen) await redis.quit();
    await postgres.end();
  }
});
