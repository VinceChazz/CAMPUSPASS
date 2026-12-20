'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect } from 'react';
import { useAuth } from '../../lib/auth';

/**
 * Admin shell: guards the whole /admin tree (client-side convenience only —
 * the API independently enforces ADMIN on every endpoint) and renders the
 * console sidebar.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { ready, hasRole } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (ready && !hasRole('ADMIN')) router.replace('/login?next=/admin');
  }, [ready, hasRole, router]);

  if (!ready) {
    return (
      <div className="loading-row" style={{ minHeight: '60vh' }}>
        <span className="spinner" /> Checking access…
      </div>
    );
  }

  if (!hasRole('ADMIN')) {
    return (
      <div className="protected-guard">
        <div>
          <div style={{ fontSize: 44 }}>🔐</div>
          <h2>Administrator access required</h2>
          <p className="muted">Redirecting you to the login page…</p>
        </div>
      </div>
    );
  }

  const navItem = (href: string, label: string, icon: string) => (
    <Link
      href={href}
      className={
        pathname === href || (href !== '/admin' && pathname.startsWith(href)) ? 'active' : ''
      }
    >
      <span aria-hidden>{icon}</span> {label}
    </Link>
  );

  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <div className="side-label">Admin console</div>
        {navItem('/admin', 'Overview', '📊')}
        {navItem('/admin/events', 'All events', '🎪')}
        {navItem('/admin/events/new', 'Create event', '＋')}
        {navItem('/admin/membership-applications', 'Membership review', '🎓')}
        <div className="side-label">Back to</div>
        <Link href="/events">
          <span aria-hidden>🌍</span> Public site
        </Link>
        <Link href="/dashboard">
          <span aria-hidden>🎓</span> Student view
        </Link>
      </aside>
      <main className="admin-main">{children}</main>
    </div>
  );
}
