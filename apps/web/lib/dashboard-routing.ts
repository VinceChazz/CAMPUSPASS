import type { UserRole } from '@campuspass/shared';

export interface DashboardLink {
  href: string;
  label: string;
}

/** Resolve available dashboard links while keeping the student dashboard primary only for students. */
export function dashboardLinksForRoles(roles: readonly UserRole[]): DashboardLink[] {
  const links: DashboardLink[] = [];
  if (roles.includes('ADMIN')) links.push({ href: '/admin', label: 'Admin' });
  if (roles.includes('ORGANIZER')) {
    links.push({ href: '/organizer', label: 'Organizer dashboard' });
  }
  if (links.length === 0 && roles.includes('STUDENT')) {
    links.push({ href: '/dashboard', label: 'My Dashboard' });
  }
  return links;
}

/** Resolve the primary dashboard consistently for login and route guards. */
export function dashboardLinkForRoles(roles: readonly UserRole[]): DashboardLink | null {
  return dashboardLinksForRoles(roles)[0] ?? null;
}

export function defaultDashboardPath(roles: readonly UserRole[]): string {
  return dashboardLinkForRoles(roles)?.href ?? '/';
}

/** Route-level convenience guard; the API independently enforces ORGANIZER as well. */
export function canAccessOrganizerRoute(roles: readonly UserRole[]): boolean {
  return roles.includes('ORGANIZER');
}
