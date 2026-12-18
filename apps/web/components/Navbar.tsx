'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { dashboardLinksForRoles } from '../lib/dashboard-routing';

export default function Navbar() {
  const { user, ready, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const linkClass = (href: string) =>
    `nav-link${pathname === href || (href !== '/' && pathname.startsWith(href)) ? ' active' : ''}`;
  const dashboardLinks = user ? dashboardLinksForRoles(user.roles) : [];

  const handleLogout = () => {
    logout();
    router.push('/');
  };

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <Link href="/" className="brand" aria-label="CampusPass home">
          <span className="brand-mark">C</span>
          CAMPUS<span className="accent">PASS</span>
        </Link>

        <button
          className="nav-toggle"
          aria-label="Toggle navigation"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          ☰
        </button>

        <nav className={`nav-links${open ? ' open' : ''}`}>
          <Link href="/" className={linkClass('/')}>Home</Link>
          <Link href="/events" className={linkClass('/events')}>Events</Link>
          {ready && dashboardLinks.map((dashboardLink) => (
            <Link
              key={dashboardLink.href}
              href={dashboardLink.href}
              className={linkClass(dashboardLink.href)}
            >
              {dashboardLink.label}
            </Link>
          ))}
        </nav>

        <div className="nav-actions">
          {ready && user ? (
            <>
              <span className="nav-user hide-mobile">
                <span className="nav-avatar">{(user.name || user.email)[0].toUpperCase()}</span>
                {user.name || user.email}
              </span>
              <button className="btn btn-ghost-light btn-sm" onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : ready ? (
            <>
              <Link href="/login" className="btn btn-ghost-light btn-sm">Log in</Link>
              <Link href="/register" className="btn btn-primary btn-sm">Get started</Link>
            </>
          ) : (
            <span className="spinner" aria-label="Loading" />
          )}
        </div>
      </div>
    </header>
  );
}
