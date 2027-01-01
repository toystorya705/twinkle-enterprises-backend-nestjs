export function normalizeRole(role?: string | null): string {
  return (role ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function hasAdminRole(roles: Array<string | null | undefined>): boolean {
  return roles.some((role) => ['admin', 'staff', 'moderator', 'super_admin'].includes(normalizeRole(role)));
}
