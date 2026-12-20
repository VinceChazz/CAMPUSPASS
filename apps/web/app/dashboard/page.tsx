'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import type { StudentMe } from '@campuspass/shared';
import EmptyState from '../../components/EmptyState';
import Footer from '../../components/Footer';
import StatusBadge from '../../components/StatusBadge';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useToast } from '../../components/Toast';
import { apiGet, apiPatch } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { defaultDashboardPath } from '../../lib/dashboard-routing';
import { formatDateTime, formatMoney } from '../../lib/format';

type Tab = 'upcoming' | 'bookings' | 'tickets';

export default function StudentDashboardPage() {
  const router = useRouter();
  const { user, ready, logout } = useAuth();
  const { toast } = useToast();

  const [data, setData] = useState<StudentMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('upcoming');

  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    apiGet<StudentMe>('/students/me')
      .then((response) => {
        setData(response);
        setName(response.profile.name);
        setPhone(response.profile.phone ?? '');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load your account'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      router.replace('/login?next=/dashboard');
      return;
    }
    const dashboardPath = defaultDashboardPath(user.roles);
    if (dashboardPath !== '/dashboard') {
      router.replace(dashboardPath);
      return;
    }
    load();
  }, [ready, user, router, load]);

  if (!ready || !user || (loading && !data)) {
    return (
      <div className="loading-row" style={{ minHeight: '60vh' }}>
        <span className="spinner" /> Loading your dashboard…
      </div>
    );
  }

  if (error) {
    return (
      <div className="protected-guard">
        <div className="alert alert-error">{error}</div>
      </div>
    );
  }

  if (!data) return null;

  const now = Date.now();
  const upcomingBookings = data.bookings.filter(
    (booking) =>
      booking.event.startsAt &&
      new Date(booking.event.startsAt).getTime() > now &&
      (booking.status === 'CONFIRMED' || booking.status === 'PENDING'),
  );

  const saveProfile = async () => {
    setSaving(true);
    try {
      const updated = await apiPatch<StudentMe>('/students/me', {
        name: name.trim(),
        phone: phone.trim(),
      });
      setData(updated);
      setEditOpen(false);
      toast('Profile updated', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section className="dash-header">
        <div className="container row-between">
          <div>
            <span className="eyebrow" style={{ color: 'var(--blue-400)' }}>Student dashboard</span>
            <h1>Hey, {data.profile.name || 'there'} 👋</h1>
            <p>
              {data.account.email} · Member since{' '}
              {new Date(data.account.createdAt).toLocaleDateString(undefined, {
                month: 'long',
                year: 'numeric',
              })}
            </p>
          </div>
          <div className="row">
            <button className="btn btn-ghost-light" onClick={() => setEditOpen(true)}>
              Edit profile
            </button>
            <button className="btn btn-primary" onClick={() => setLogoutOpen(true)}>
              Log out
            </button>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingBottom: 0 }}>
        <div className="container">
          <Link href="/dashboard/membership" className="surface-card" style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:20,textDecoration:'none'}}>
            <span><strong>Student membership verification</strong><br/><small className="muted">Apply, upload identity evidence, and track institutional review.</small></span><span aria-hidden>→</span>
          </Link>
        </div>
      </section>

      <section className="section" style={{ paddingBottom: 20 }}>
        <div className="container stack">
          <div className="stat-grid">
            <div className="stat-card accent">
              <div className="label">Upcoming events</div>
              <div className="value">{upcomingBookings.length}</div>
              <div className="sub">registered &amp; upcoming</div>
            </div>
            <div className="stat-card">
              <div className="label">Total bookings</div>
              <div className="value">{data.bookings.length}</div>
              <div className="sub">all-time booking records</div>
            </div>
            <div className="stat-card success">
              <div className="label">Tickets</div>
              <div className="value">{data.tickets.length}</div>
              <div className="sub">issued to you</div>
            </div>
            <div className="stat-card">
              <div className="label">Account</div>
              <div className="value" style={{ fontSize: 17, paddingTop: 8 }}>
                {data.account.roles.join(', ')}
              </div>
              <div className="sub">{data.profile.phone || 'No phone on file'}</div>
            </div>
          </div>

          <div className="row" style={{ gap: 8 }}>
            {(
              [
                ['upcoming', `Upcoming registered events (${upcomingBookings.length})`],
                ['bookings', `Booking history (${data.bookings.length})`],
                ['tickets', `Ticket history (${data.tickets.length})`],
              ] as Array<[Tab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                className={`chip${tab === key ? ' active' : ''}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'upcoming' &&
            (upcomingBookings.length === 0 ? (
              <EmptyState
                icon="🗓️"
                title="No upcoming registrations"
                message="When booking opens in Phase 3, your registered events will appear here with their dates and venues."
                action={
                  <Link href="/events" className="btn btn-primary">Find something to attend</Link>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Date</th>
                      <th>Venue</th>
                      <th>Booking</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {upcomingBookings.map((booking) => (
                      <tr key={booking.id}>
                        <td>
                          <Link href={`/events/${booking.event.id}`} className="cell-title">
                            {booking.event.title}
                          </Link>
                          <div className="cell-sub">{booking.reference}</div>
                        </td>
                        <td>{formatDateTime(booking.event.startsAt)}</td>
                        <td className="muted">—</td>
                        <td>{formatMoney(booking.subtotal)}</td>
                        <td>
                          <StatusBadge status={booking.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {tab === 'bookings' &&
            (data.bookings.length === 0 ? (
              <EmptyState
                icon="🧾"
                title="No bookings yet"
                message="Your booking history will show every reservation you make — starting when online booking launches in Phase 3."
                action={
                  <Link href="/events" className="btn btn-primary">Browse events</Link>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Event</th>
                      <th>Placed</th>
                      <th>Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bookings.map((booking) => (
                      <tr key={booking.id}>
                        <td className="strong">{booking.reference}</td>
                        <td>
                          <Link href={`/events/${booking.event.id}`} className="cell-title">
                            {booking.event.title}
                          </Link>
                        </td>
                        <td className="muted">{formatDateTime(booking.createdAt)}</td>
                        <td>{formatMoney(booking.subtotal)}</td>
                        <td>
                          <StatusBadge status={booking.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {tab === 'tickets' &&
            (data.tickets.length === 0 ? (
              <EmptyState
                icon="🎫"
                title="No tickets yet"
                message="Digital tickets (with QR codes for gate entry) will appear here after your first booking is confirmed."
              />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Ticket</th>
                      <th>Event</th>
                      <th>Type</th>
                      <th>Issued</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.tickets.map((ticket) => (
                      <tr key={ticket.id}>
                        <td className="strong">{ticket.ticketNumber}</td>
                        <td>{ticket.event.title}</td>
                        <td className="muted">{ticket.ticketType.name}</td>
                        <td className="muted">{formatDateTime(ticket.createdAt)}</td>
                        <td>
                          <StatusBadge status={ticket.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
        </div>
      </section>

      <ConfirmDialog
        open={editOpen}
        title="Edit profile"
        message={
          <div className="stack" style={{ gap: 12 }}>
            <div className="field">
              <label htmlFor="profile-name">Full name</label>
              <input
                id="profile-name"
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="profile-phone">Phone (optional)</label>
              <input
                id="profile-phone"
                className="input"
                placeholder="+91 9876543210"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
              <span className="hint">Digits, spaces and + ( ) - only.</span>
            </div>
          </div>
        }
        confirmLabel="Save changes"
        busy={saving}
        onConfirm={saveProfile}
        onCancel={() => setEditOpen(false)}
      />

      <ConfirmDialog
        open={logoutOpen}
        title="Log out of CampusPass?"
        message="You'll need to sign in again to reach your dashboard."
        confirmLabel="Log out"
        danger
        onConfirm={() => {
          logout();
          router.push('/');
        }}
        onCancel={() => setLogoutOpen(false)}
      />

      <Footer />
    </>
  );
}
