export const USER_ROLES = [
  'owner_admin',
  'backup_admin',
  'secretary',
  'seller',
  'buyer',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const PERMISSIONS = [
  'dashboard:read',
  'developments:read',
  'developments:write',
  'inventory:read',
  'inventory:write',
  'buyers:read_assigned',
  'buyers:read_tenant',
  'buyers:write',
  'payments:capture_cash',
  'payments:capture_transfer',
  'payments:validate',
  'contracts:issue',
  'contracts:approve',
  'expenses:submit',
  'expenses:approve',
  'refunds:approve',
  'commissions:approve',
  'team:manage',
  'audit:read',
  'buyer_portal:read_own',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Matriz inicial de permisos para revisión funcional.
 * Los permisos reales siempre se comprobarán en el servidor,
 * usando la membresía activa y la empresa de la sesión autenticada.
 */
export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  owner_admin: PERMISSIONS,
  backup_admin: PERMISSIONS,
  secretary: [
    'dashboard:read',
    'developments:read',
    'inventory:read',
    'buyers:read_tenant',
    'payments:capture_cash',
    'payments:capture_transfer',
    'expenses:submit',
  ],
  seller: [
    'dashboard:read',
    'developments:read',
    'inventory:read',
    'buyers:read_assigned',
  ],
  buyer: [
    'buyer_portal:read_own',
  ],
};

export function roleHasPermission(
  role: UserRole,
  permission: Permission,
): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
