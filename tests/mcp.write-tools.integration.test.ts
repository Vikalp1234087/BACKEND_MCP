import assert from "node:assert/strict";
import { test } from "node:test";
import "dotenv/config";
import { Pool } from "pg";
import {
  assertToolDenied,
  StdioMcpClient,
  startMcpServer,
  stopServer,
  waitForPostgres,
} from "./helpers/mcp-test-helpers.js";

test("write tools are denied by default", async () => {
  const databaseUrl = process.env.DATABASE_URL
    ?? "postgresql://postgres:localdevpassword@localhost:5433/backend_mcp";
  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
  const postgres = new Pool({ connectionString: databaseUrl });
  let child: ReturnType<typeof startMcpServer> | undefined;

  try {
    await waitForPostgres(postgres);

    child = startMcpServer(databaseUrl, redisUrl, false);
    const client = new StdioMcpClient(child);
    await client.initialize();

    const toolsResponse = await client.request("tools/list");
    assert.ok(toolsResponse.result, "MCP tools/list should succeed");
    const toolNames = (toolsResponse.result.tools as Array<{ name: string }>)
      .map((tool) => tool.name);
    assert.ok(toolNames.includes("postgres_update_user"));
    assert.ok(toolNames.includes("postgres_delete_user"));

    const userId = "00000000-0000-4000-8000-000000000003";
    await assertToolDenied(client, "postgres_update_user", {
      userId,
      name: "Must not be written",
    });
    await assertToolDenied(client, "postgres_delete_user", {
      userId,
      confirm: true,
    });
  } finally {
    if (child) await stopServer(child);
    await postgres.end();
  }
});
