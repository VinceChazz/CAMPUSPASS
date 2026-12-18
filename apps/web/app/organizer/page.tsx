'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import type { EventListItem, Paginated } from '@campuspass/shared';
import EventAccessBadge from '../../components/EventAccessBadge';
import EmptyState from '../../components/EmptyState';
import StatusBadge from '../../components/StatusBadge';
import { organizerEventApi } from '../../lib/event-management';
import { useAuth } from '../../lib/auth';
import { formatDayRange } from '../../lib/format';

export default function OrganizerDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Paginated<EventListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({ page: '1', pageSize: '6', sort: 'newest' });
      setData(await organizerEventApi.list(query));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load your organizer dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="loading-row" style={{ minHeight: 300 }}>
        <span className="spinner" /> Loading your organizer dashboard…
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="admin-page-head">
        <div>
          <span className="eyebrow">Organizer workspace</span>
          <h1>Welcome{user?.name ? `, ${user.name}` : ''}</h1>
          <div className="sub">Create and manage events assigned to your organizer account.</div>
        </div>
        <div className="row">
          <Link href="/organizer/events" className="btn btn-outline">Manage events</Link>
          <Link href="/organizer/events/new" className="btn btn-primary">＋ Create event</Link>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <div className="row-between" style={{ gap: 12 }}>
            <span>{error}</span>
            <button className="btn btn-outline btn-sm" onClick={() => void load()} disabled={loading}>
              Retry
            </button>
          </div>
        </div>
      )}

      {data && (
        <>
          <div className="stat-grid">
            <div className="stat-card accent">
              <div className="label">Your events</div>
              <div className="value">{data.total.toLocaleString('en-IN')}</div>
              <div className="sub">managed in this workspace</div>
            </div>
            <div className="stat-card">
              <div className="label">Recent updates</div>
              <div className="value">{data.items.length}</div>
              <div className="sub">latest events shown below</div>
            </div>
            <div className="stat-card success">
              <div className="label">Published recently</div>
              <div className="value">
                {data.items.filter((event) => event.status === 'PUBLISHED').length}
              </div>
              <div className="sub">among the latest {data.items.length} events</div>
            </div>
          </div>

          <div>
            <div className="row-between mb-4">
              <div>
                <h2 style={{ fontSize: 19, margin: 0 }}>Recently created events</h2>
                <p className="muted small" style={{ margin: '4px 0 0' }}>
                  Only events returned for your signed-in organizer account are shown here.
                </p>
              </div>
              <Link href="/organizer/events" className="btn btn-outline btn-sm">View all →</Link>
            </div>

            {data.items.length === 0 ? (
              <EmptyState
                icon="🎪"
                title="No events yet"
                message="Create your first event to start building your organizer workspace."
                action={
                  <Link href="/organizer/events/new" className="btn btn-primary">
                    ＋ Create event
                  </Link>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="data organizer-events-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Date</th>
                      <th>Venue</th>
                      <th>Status</th>
                      <th>Registration access</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((event) => (
                      <tr key={event.id}>
                        <td>
                          <Link href={`/organizer/events/${event.id}`} className="cell-title">
                            {event.title}
                          </Link>
                          <div className="cell-sub">{event.category.name}</div>
                        </td>
                        <td className="small">{formatDayRange(event.startsAt, event.endsAt)}</td>
                        <td className="muted">{event.venue.name}</td>
                        <td><StatusBadge status={event.status} /></td>
                        <td><EventAccessBadge access={event.access} /></td>
                        <td>
                          <div className="row-actions">
                            <Link href={`/organizer/events/${event.id}`} className="btn btn-outline btn-sm">
                              View
                            </Link>
                            {event.status !== 'CANCELLED' && (
                              <Link
                                href={`/organizer/events/${event.id}/edit`}
                                className="btn btn-outline btn-sm"
                              >
                                Edit
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
