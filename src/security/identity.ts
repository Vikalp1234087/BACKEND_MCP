import "dotenv/config";
import { z } from "zod";

export interface AuthenticatedUser {
    userId: string;
    authMethod: "development";
}

const uuidSchema = z.string().uuid();

export function getCurrentUser() : AuthenticatedUser {
    const userId = process.env.MCP_DEV_USER_ID;
    if(process.env.NODE_ENV !== "development") {
        throw new Error("getCurrentUser can only be used in development mode");
    }

    const processedUserId = uuidSchema.safeParse(userId);
    if(!processedUserId.success) {
        throw new Error("MCP_DEV_USER_ID is not a valid UUID");
    }

    return {
        userId: processedUserId.data,
        authMethod: "development"
    };
}