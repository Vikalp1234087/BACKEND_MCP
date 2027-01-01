import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import type { Pool } from "pg";

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
};

export class StdioMcpClient {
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

export function responseText(result: Record<string, unknown>): string {
  const content = result.content;
  assert.ok(Array.isArray(content), "MCP result should contain content blocks");
  const textBlock = content.find((block) =>
    typeof block === "object" && block !== null && "text" in block,
  ) as { text: string } | undefined;
  assert.ok(textBlock, "MCP result should contain a text block");
  return textBlock.text;
}

export async function waitForPostgres(postgres: Pool): Promise<void> {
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

export function startMcpServer(
  databaseUrl: string,
  redisUrl: string,
  writeToolsEnabled: boolean,
): ChildProcessWithoutNullStreams {
  return spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      NODE_ENV: "development",
      MCP_ENABLE_WRITE_TOOLS: String(writeToolsEnabled),
      MCP_DEV_USER_ID: process.env.MCP_DEV_USER_ID
        ?? "00000000-0000-4000-8000-000000000001",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
}

export async function stopServer(
  child: ChildProcessWithoutNullStreams,
): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;

  child.kill("SIGTERM");
  await Promise.race([once(child, "exit"), delay(2_000)]);

  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
  }
}

export async function assertToolDenied(
  client: StdioMcpClient,
  name: string,
  args: Record<string, unknown>,
): Promise<void> {
  const response = await client.request("tools/call", {
    name,
    arguments: args,
  });

  const denied = response.error !== undefined || response.result?.isError === true;
  assert.equal(
    denied,
    true,
    `${name} should have been denied`,
  );
}
