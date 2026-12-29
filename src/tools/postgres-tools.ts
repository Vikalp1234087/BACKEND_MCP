import {McpServer} from "@modelcontextprotocol/server";
import * as z from "zod";
import {pgPool} from "../db/postgres.js";
import { authorize } from "../security/authorization.js";

export const registerPostgresTools = (server: McpServer) => {
    server.registerTool(
        "postgres_get_user",
        {
        description: "Get user by ID from PostgreSQL",
        inputSchema: z.object({
            userId: z.string().uuid()
        })
        },
        async ({userId}) => {
            authorize("users:read");
            try{
                const result = await pgPool.query("SELECT * FROM users WHERE id = $1", [userId]);
                if (result.rows.length === 0) {
                return {
                    isError: true,
                    content: [{
                        type: "text",
                        text: "User not found"
                    }]
                };
            }
                return {
                    content: [{
                        type: "text",
                        text: JSON.stringify(result.rows[0] ?? null)
                    }]
                };
            }catch(err){
                console.error("Error fetching user:", err);
                return {
                    isError: true,
                    content: [{
                        type: "text",
                        text: err instanceof Error ? err.message : "Unknown database error"
                    }]
                };
            }
        }
    )

    server.registerTool(
        "postgres_list_users",
        {
            description: "List all recent users from PostgreSQL",
            inputSchema: z.object({
                limit: z.number().int().min(1).max(100).default(10),
                offset: z.number().int().min(0).default(0)
            })
        },
        async ({limit,  offset}) => {
            authorize("users:read");
            try{
                const result = await pgPool.query(
                    `SELECT id, name, email,created_at, updated_at
                    FROM users
                    ORDER BY created_at DESC, id ASC
                    LIMIT $1 OFFSET $2`,
                    [limit, offset]
                    );
                return {
                    content: [{
                        type: "text",
                        text: JSON.stringify(result.rows)
                    }]
                };
            }catch(err){
                console.error("Error listing users:", err);

                return {
                    isError: true,
                    content: [{
                    type: "text",
                    text: err instanceof Error ? err.message : "Unknown database error"
                    }]
                };
            }
        }
    )

    server.registerTool(
        "postgres_find_user",
        {
            description: "Find a user by name in PostgreSQL",
            inputSchema: z.object({
                name: z.string().trim().min(1).max(100)
            })
        },
        async ({name}) => {
            authorize("users:read");
            try{

                const result = await pgPool.query("SELECT * FROM users WHERE name ILIKE $1", [`%${name}%`]);
                if (result.rows.length === 0) {
                    return {
                        isError: true,
                        content: [{
                            type: "text",
                            text: "No users found"
                        }]
                    };
                }
                return {
                    content: [{
                        type: "text",
                        text: JSON.stringify(result.rows)
                    }]
                };

            }catch(err){
                console.error("Error finding user:", err);
                return {
                    isError: true,
                    content: [{
                        type: "text",
                        text: err instanceof Error ? err.message : "Unknown database error"
                    }]
                };
            }
        }
    )
}
