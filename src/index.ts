import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from
    "@modelcontextprotocol/server/stdio";
import { registerPostgresTools } from "./tools/postgres-tools.js";
import {testPostgresConnection} from "./db/postgres.js";
import { registerRedisTools } from "./tools/redis-tools.js";
import { connectRedis } from "./db/redis.js";
import dotenv from "dotenv";
import { getCurrentUser } from "./security/identity.js";
dotenv.config();

const server = new McpServer({
    name: "postgres-redis-mcp",
    version: "1.0.0"
});

registerRedisTools(server);
registerPostgresTools(server);

async function main(){
    getCurrentUser(); // This will throw an error if not in development mode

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