'use client';

import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import type { AdminStats, EventListItem, Paginated } from '@campuspass/shared';
import StatusBadge from '../../components/StatusBadge';
import { apiGet } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDayRange, formatMoney } from '../../lib/format';

export default function AdminOverviewPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [recent, setRecent] = useState<EventListItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiGet<AdminStats>('/admin/events/stats'),
      apiGet<Paginated<EventListItem>>('/admin/events?pageSize=6&sort=newest'),
    ])
      .then(([statsRes, eventsRes]) => {
        setStats(statsRes);
        setRecent(eventsRes.items);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load overview'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="loading-row">
        <span className="spinner" /> Loading overview…
      </div>
    );
  }

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!stats) return null;

  const cards: Array<{ label: string; value: number; sub: string; className?: string }> = [
    { label: 'Total events', value: stats.total, sub: 'all time' },
    { label: 'Published', value: stats.published, sub: 'visible to students', className: 'success' },
    { label: 'Drafts', value: stats.draft, sub: 'work in progress' },
    { label: 'Cancelled', value: stats.cancelled, sub: 'hidden from public', className: 'danger' },
    { label: 'Total capacity', value: stats.totalCapacity, sub: 'seats across all events', className: 'accent' },
    { label: 'Upcoming', value: stats.upcoming, sub: 'published & not started', className: 'accent' },
  ];

  return (
    <div className="stack">
      <div className="admin-page-head">
        <div>
          <h1>Overview</h1>
          <div className="sub">
            Welcome back{user?.name ? `, ${user.name}` : ''} — here&apos;s the state of your events.
          </div>
        </div>
        <div className="row">
          <Link href="/admin/events" className="btn btn-outline">Manage events</Link>
          <Link href="/admin/events/new" className="btn btn-primary">＋ Create event</Link>
        </div>
      </div>

      <div className="stat-grid">
        {cards.map((card) => (
          <div key={card.label} className={`stat-card ${card.className ?? ''}`}>
            <div className="label">{card.label}</div>
            <div className="value">{card.value.toLocaleString('en-IN')}</div>
            <div className="sub">{card.sub}</div>
          </div>
        ))}
      </div>

      <div className="alert alert-info">
        Booking and revenue statistics are intentionally not shown — they arrive with Phase 3&apos;s
        booking engine. Everything above is computed live from PostgreSQL.
      </div>

      <div>
        <div className="row-between mb-4">
          <h2 style={{ fontSize: 19, margin: 0 }}>Recently created events</h2>
          <Link href="/admin/events" className="btn btn-outline btn-sm">View all →</Link>
        </div>

        {recent.length === 0 ? (
          <div className="empty-state">
            <div className="icon">🎪</div>
            <h3>No events yet</h3>
            <p>Create your first event and it will show up here.</p>
            <Link href="/admin/events/new" className="btn btn-primary">
              Create event
            </Link>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Date</th>
                  <th>Venue</th>
                  <th>From</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((event) => (
                  <tr key={event.id}>
                    <td>
                      <Link href={`/admin/events/${event.id}`} className="cell-title">
                        {event.title}
                      </Link>
                      <div className="cell-sub">{event.category.name}</div>
                    </td>
                    <td>{formatDayRange(event.startsAt, event.endsAt)}</td>
                    <td className="muted">{event.venue.name}</td>
                    <td>{formatMoney(event.priceFrom)}</td>
                    <td>
                      <StatusBadge status={event.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
