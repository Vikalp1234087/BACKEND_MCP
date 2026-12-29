export type Permission =
    | "users:read"
    | "users:update"
    | "users:delete";

const allowedPermissions = new Set<Permission>([
    "users:read"
]);

export function authorize(
    permission: Permission
): void {
    if (!allowedPermissions.has(permission)) {
        throw new Error(
            `Unauthorized operation: ${permission}`
        );
    }
}