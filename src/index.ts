import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from
    "@modelcontextprotocol/server/stdio";
import { registerPostgresTools } from "./tools/postgres-tools.js";
import {testPostgresConnection} from "./db/postgres.js";
import { registerRedisTools } from "./tools/redis-tools.js";
import { connectRedis } from "./db/redis.js";

const server = new McpServer({
    name: "postgres-redis-mcp",
    version: "1.0.0"
});

registerRedisTools(server);
registerPostgresTools(server);

async function main(){
    const transport = new StdioServerTransport();
    //cannot use 2 connection calls, so moved testPostgresConnection before connect
  ///  await server.connect(transport);
    console.error("PostgreSQL MCP server started");

    await testPostgresConnection();
    await connectRedis();
    await server.connect(transport);

}


main().catch((error) => {
    console.error("Failed to start MCP server:", error);
    process.exitCode = 1;
});