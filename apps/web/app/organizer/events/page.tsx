'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import type { EventListItem, Paginated } from '@campuspass/shared';
import EventAccessBadge from '../../../components/EventAccessBadge';
import ConfirmDialog from '../../../components/ConfirmDialog';
import EmptyState from '../../../components/EmptyState';
import StatusBadge from '../../../components/StatusBadge';
import { useToast } from '../../../components/Toast';
import { organizerEventApi, type EventManagementAction } from '../../../lib/event-management';
import { formatDayRange } from '../../../lib/format';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'COMPLETED', label: 'Completed' },
];

type PendingAction = { kind: EventManagementAction; event: EventListItem } | null;

type DialogCopy = { title: string; message: string; confirm: string; danger: boolean };

export default function OrganizerEventsPage() {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paginated<EventListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingAction>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        page: String(page),
        pageSize: '10',
        sort: 'newest',
      });
      if (search.trim()) query.set('search', search.trim());
      if (status) query.set('status', status);
      setData(await organizerEventApi.list(query));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load your events');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), search ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [load, search]);

  const runAction = async () => {
    if (!pending) return;
    const { kind, event } = pending;
    setBusy(true);
    try {
      await organizerEventApi.setStatus(event.id, kind);
      const verb = kind === 'publish' ? 'published' : kind === 'unpublish' ? 'unpublished' : 'cancelled';
      toast(`“${event.title}” ${verb}`, 'success');
      setPending(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Event action failed', 'error');
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  const dialogCopy = (): DialogCopy => {
    if (!pending) return { title: '', message: '', confirm: '', danger: false };
    const title = pending.event.title;
    switch (pending.kind) {
      case 'publish':
        return {
          title: `Publish “${title}”?`,
          message: 'The event becomes visible in public event listings as soon as it is published.',
          confirm: 'Publish event',
          danger: false,
        };
      case 'unpublish':
        return {
          title: `Unpublish “${title}”?`,
          message: 'The event returns to draft and is removed from public event listings.',
          confirm: 'Unpublish',
          danger: false,
        };
      case 'cancel':
        return {
          title: `Cancel “${title}”?`,
          message: 'Cancelled events are permanently hidden and cannot be edited or republished.',
          confirm: 'Cancel event',
          danger: true,
        };
    }
  };

  const copy = dialogCopy();
  const totalPages = data?.totalPages ?? 1;

  return (
    <div className="stack">
      <div className="admin-page-head">
        <div>
          <h1>My events</h1>
          <div className="sub">Manage events assigned to your organizer account.</div>
        </div>
        <Link href="/organizer/events/new" className="btn btn-primary">＋ Create event</Link>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <span aria-hidden>🔍</span>
          <input
            type="search"
            placeholder="Search your events…"
            value={search}
            onChange={(changeEvent) => {
              setSearch(changeEvent.target.value);
              setPage(1);
            }}
            aria-label="Search your events"
          />
        </div>
        <select
          className="select"
          value={status}
          onChange={(changeEvent) => {
            setStatus(changeEvent.target.value);
            setPage(1);
          }}
          aria-label="Filter by event status"
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        {(search || status) && (
          <button
            className="btn btn-outline btn-sm"
            onClick={() => {
              setSearch('');
              setStatus('');
              setPage(1);
            }}
          >
            Reset
          </button>
        )}
      </div>

      {error && data && <div className="alert alert-error" role="alert">{error}</div>}

      {loading && !data ? (
        <div className="card" style={{ padding: 18 }} aria-label="Loading events">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton" style={{ height: 54, marginBottom: 10 }} />
          ))}
        </div>
      ) : !data && error ? (
        <div className="alert alert-error" role="alert">
          <div className="row-between" style={{ gap: 12 }}>
            <span>{error}</span>
            <button className="btn btn-outline btn-sm" onClick={() => void load()} disabled={loading}>
              Retry
            </button>
          </div>
        </div>
      ) : data && data.items.length === 0 ? (
        <EmptyState
          icon="🎪"
          title={search || status ? 'No events match' : 'No events yet'}
          message={search || status
            ? 'Try another search or clear the filters.'
            : 'Create your first event to get started.'}
          action={
            <Link href="/organizer/events/new" className="btn btn-primary">
              ＋ Create event
            </Link>
          }
        />
      ) : data ? (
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
                        <Link href={`/organizer/events/${event.id}/edit`} className="btn btn-outline btn-sm">
                          Edit
                        </Link>
                      )}
                      {event.status === 'DRAFT' && (
                        <button className="btn btn-success btn-sm" onClick={() => setPending({ kind: 'publish', event })}>
                          Publish
                        </button>
                      )}
                      {event.status === 'PUBLISHED' && (
                        <>
                          <button className="btn btn-outline btn-sm" onClick={() => setPending({ kind: 'unpublish', event })}>
                            Unpublish
                          </button>
                          <button className="btn btn-outline btn-sm text-danger" onClick={() => setPending({ kind: 'cancel', event })}>
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {data && data.totalPages > 1 && (
        <nav className="pagination" aria-label="Event list pagination">
          <button
            className="page-btn"
            disabled={page <= 1 || loading}
            onClick={() => setPage((value) => Math.max(value - 1, 1))}
          >
            ← Prev
          </button>
          <span className="muted small">Page {page} of {totalPages} · {data.total} events</span>
          <button
            className="page-btn"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((value) => Math.min(value + 1, totalPages))}
          >
            Next →
          </button>
        </nav>
      )}

      <ConfirmDialog
        open={pending !== null}
        title={copy.title}
        message={copy.message}
        confirmLabel={copy.confirm}
        danger={copy.danger}
        busy={busy}
        onConfirm={runAction}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
