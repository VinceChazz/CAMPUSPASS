'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect } from 'react';
import { useAuth } from '../../lib/auth';
import { canAccessOrganizerRoute, defaultDashboardPath } from '../../lib/dashboard-routing';

/** Client-side route guard and navigation shell for organizer pages. */
export default function OrganizerLayout({ children }: { children: React.ReactNode }) {
  const { ready, user, hasRole } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const organizerAllowed = Boolean(user && canAccessOrganizerRoute(user.roles));

  useEffect(() => {
    if (!ready || organizerAllowed) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(pathname || '/organizer')}`);
      return;
    }
    router.replace(defaultDashboardPath(user.roles));
  }, [ready, user, organizerAllowed, pathname, router]);

  if (!ready) {
    return (
      <div className="loading-row" style={{ minHeight: '60vh' }}>
        <span className="spinner" /> Checking access…
      </div>
    );
  }

  if (!organizerAllowed) {
    return (
      <div className="protected-guard">
        <div>
          <div style={{ fontSize: 44 }}>🔐</div>
          <h2>Organizer access required</h2>
          <p className="muted">Redirecting you to the appropriate dashboard…</p>
        </div>
      </div>
    );
  }

  const navItem = (href: string, label: string, icon: string) => (
    <Link
      href={href}
      className={
        pathname === href || (href !== '/organizer' && pathname.startsWith(href)) ? 'active' : ''
      }
    >
      <span aria-hidden>{icon}</span> {label}
    </Link>
  );

  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <div className="side-label">Organizer workspace</div>
        {navItem('/organizer', 'Overview', '📊')}
        {navItem('/organizer/events', 'My events', '🎪')}
        {navItem('/organizer/events/new', 'Create event', '＋')}
        <div className="side-label">Back to</div>
        <Link href="/events">
          <span aria-hidden>🌍</span> Public site
        </Link>
        {hasRole('ADMIN') && (
          <Link href="/admin">
            <span aria-hidden>🛡️</span> Admin console
          </Link>
        )}
      </aside>
      <main className="admin-main">{children}</main>
    </div>
  );
}
