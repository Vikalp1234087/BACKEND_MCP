import {McpServer} from "@modelcontextprotocol/server";
import * as z from "zod";
import {pgPool} from "../db/postgres.js";
import { authorize } from "../security/authorization.js";
import { invalidateCache } from "../db/redis.js";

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

    server.registerTool(
        "postgres_update_user",
        {
            description: "Update a user's name and/or email in PostgreSQL by exact UUID. Available only when development write tools are explicitly enabled.",
            inputSchema: z.object({
                userId: z.string().uuid(),
                name: z.string().trim().min(1).max(100).optional(),
                email: z.string().trim().email().max(254).optional()
            }).refine((input) => input.name !== undefined || input.email !== undefined, {
                message: "Provide a new name, email, or both"
            })
        },
        async ({ userId, name, email }) => {
            authorize("users:update");
            try {
                const result = await pgPool.query(
                    `UPDATE users
                    SET name = COALESCE($2, name),
                        email = COALESCE($3, email),
                        updated_at = NOW()
                    WHERE id = $1
                    RETURNING id, name, email, created_at, updated_at`,
                    [userId, name ?? null, email ?? null]
                );

                if (result.rows.length === 0) {
                    return {
                        isError: true,
                        content: [{ type: "text", text: "User not found" }]
                    };
                }
                await invalidateCache(userId);

                return {
                    content: [{ type: "text", text: JSON.stringify(result.rows[0]) }]
                };
            } catch (err) {
                console.error("Error updating user:", err);
                return {
                    isError: true,
                    content: [{
                        type: "text",
                        text: err instanceof Error ? err.message : "Unknown database error"
                    }]
                };
            }
        }
    );

    server.registerTool(
        "postgres_delete_user",
        {
            description: "Permanently delete a user from PostgreSQL by exact UUID. Requires confirm=true and development write tools to be explicitly enabled.",
            inputSchema: z.object({
                userId: z.string().uuid(),
                confirm: z.literal(true)
            })
        },
        async ({ userId }) => {
            authorize("users:delete");
            try {
                const result = await pgPool.query(
                    "DELETE FROM users WHERE id = $1 RETURNING id, name, email",
                    [userId]
                );

                await invalidateCache(userId);

                if (result.rows.length === 0) {
                    return {
                        isError: true,
                        content: [{ type: "text", text: "User not found" }]
                    };
                }

                return {
                    content: [{ type: "text", text: JSON.stringify(result.rows[0]) }]
                };
            } catch (err) {
                console.error("Error deleting user:", err);
                return {
                    isError: true,
                    content: [{
                        type: "text",
                        text: err instanceof Error ? err.message : "Unknown database error"
                    }]
                };
            }
        }
    );
}
