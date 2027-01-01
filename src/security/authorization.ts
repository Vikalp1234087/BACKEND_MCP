export type Permission =
    | "users:read"
    | "users:update"
    | "users:delete";

const alwaysAllowed = new Set<Permission>([
    "users:read"
]);

const developmentWritePermissions = new Set<Permission>([
    "users:update",
    "users:delete"
]);

export function authorize(permission: Permission): void {
    if (alwaysAllowed.has(permission)) return;

    const writeToolsEnabled =
        process.env.NODE_ENV === "development" &&
        process.env.MCP_ENABLE_WRITE_TOOLS === "true";

    if (
        writeToolsEnabled &&
        developmentWritePermissions.has(permission)
    ) {
        return;
    }

    throw new Error(`Unauthorized operation: ${permission}`);
}