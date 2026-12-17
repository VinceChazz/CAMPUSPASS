import Link from 'next/link';
import React from 'react';

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <div className="brand" style={{ marginBottom: 12 }}>
              <span className="brand-mark">C</span>
              CAMPUS<span className="accent">PASS</span>
            </div>
            <p style={{ maxWidth: 320, fontSize: 14 }}>
              The premium college events platform — discover fests, workshops and talks on campus,
              and manage them from one place.
            </p>
          </div>
          <div>
            <h4>Explore</h4>
            <Link href="/events">All events</Link>
            <Link href="/events?sort=date_asc">Upcoming</Link>
            <Link href="/events?category=Hackathons">Hackathons</Link>
            <Link href="/events?category=Workshops">Workshops</Link>
          </div>
          <div>
            <h4>Account</h4>
            <Link href="/login">Log in</Link>
            <Link href="/register">Create account</Link>
            <Link href="/dashboard">Student dashboard</Link>
          </div>
          <div>
            <h4>Organisers</h4>
            <Link href="/admin">Admin console</Link>
            <Link href="/admin/events/new">Create an event</Link>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} CampusPass. Built for campus life.</span>
          <span>Payments &amp; QR entry arrive in Phase 3.</span>
        </div>
      </div>
    </footer>
  );
}
