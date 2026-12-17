'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import type { CategoryOption, EventListItem, Paginated } from '@campuspass/shared';
import ConfirmDialog from '../../../components/ConfirmDialog';
import EmptyState from '../../../components/EmptyState';
import PosterImage from '../../../components/PosterImage';
import StatusBadge from '../../../components/StatusBadge';
import { useToast } from '../../../components/Toast';
import { apiDelete, apiGet, apiPatch } from '../../../lib/api';
import { formatDayRange, formatMoney } from '../../../lib/format';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'COMPLETED', label: 'Completed' },
];

type PendingAction = {
  kind: 'publish' | 'unpublish' | 'cancel' | 'delete';
  event: EventListItem;
} | null;

export default function AdminEventsPage() {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [data, setData] = useState<Paginated<EventListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingAction>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      const response = await apiGet<Paginated<EventListItem>>(`/admin/events?${params}`);
      setData(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, [page, search, status, category]);

  useEffect(() => {
    apiGet<{ items: CategoryOption[] }>('/events/categories')
      .then((response) => setCategories(response.items))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(load, search ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [load, search]);

  const runAction = async () => {
    if (!pending) return;
    const { kind, event } = pending;
    setBusy(true);
    try {
      if (kind === 'delete') {
        await apiDelete(`/admin/events/${event.id}`);
        toast(`“${event.title}” deleted`, 'success');
      } else {
        await apiPatch<{ event: EventListItem }>(`/admin/events/${event.id}/${kind}`);
        const verb =
          kind === 'publish' ? 'published' : kind === 'unpublish' ? 'unpublished' : 'cancelled';
        toast(`“${event.title}” ${verb}`, 'success');
      }
      setPending(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Action failed', 'error');
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  const totalPages = data?.totalPages ?? 1;

  const dialogCopy = (): { title: string; message: string; confirm: string; danger: boolean } => {
    if (!pending) return { title: '', message: '', confirm: '', danger: false };
    const title = pending.event.title;
    switch (pending.kind) {
      case 'publish':
        return {
          title: `Publish “${title}”?`,
          message: 'The event becomes visible on the student homepage and event discovery immediately.',
          confirm: 'Publish event',
          danger: false,
        };
      case 'unpublish':
        return {
          title: `Unpublish “${title}”?`,
          message: 'The event returns to draft and disappears from all public listings.',
          confirm: 'Unpublish',
          danger: false,
        };
      case 'cancel':
        return {
          title: `Cancel “${title}”?`,
          message:
            'Cancelled events are hidden from students and can no longer be edited or republished. This cannot be undone.',
          confirm: 'Cancel event',
          danger: true,
        };
      case 'delete':
        return {
          title: `Delete “${title}”?`,
          message:
            'The draft and all of its ticket types are permanently removed. Only drafts without bookings can be deleted.',
          confirm: 'Delete draft',
          danger: true,
        };
    }
  };

  const copy = dialogCopy();

  return (
    <div className="stack">
      <div className="admin-page-head">
        <div>
          <h1>Event management</h1>
          <div className="sub">Create, publish, update and cancel every campus event.</div>
        </div>
        <Link href="/admin/events/new" className="btn btn-primary">＋ Create event</Link>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <span aria-hidden>🔍</span>
          <input
            type="search"
            placeholder="Search events…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            aria-label="Search events"
          />
        </div>
        <select
          className="select"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={category}
          onChange={(event) => {
            setCategory(event.target.value);
            setPage(1);
          }}
          aria-label="Filter by category"
        >
          <option value="">All categories</option>
          {categories.map((option) => (
            <option key={option.id} value={option.name}>
              {option.name}
            </option>
          ))}
        </select>
        {(search || status || category) && (
          <button
            className="btn btn-outline btn-sm"
            onClick={() => {
              setSearch('');
              setStatus('');
              setCategory('');
              setPage(1);
            }}
          >
            Reset
          </button>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading && !data ? (
        <div className="card" style={{ padding: 18 }}>
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton" style={{ height: 54, marginBottom: 10 }} />
          ))}
        </div>
      ) : data && data.items.length === 0 ? (
        <EmptyState
          icon="🎪"
          title="No events match"
          message="Adjust the filters, or create a new event to get started."
          action={
            <Link href="/admin/events/new" className="btn btn-primary">
              Create event
            </Link>
          }
        />
      ) : data ? (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th style={{ width: 70 }}>Poster</th>
                <th>Event</th>
                <th>Category</th>
                <th>Date</th>
                <th>Venue</th>
                <th>Capacity</th>
                <th>Status</th>
                <th style={{ width: 300 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((event) => (
                <tr key={event.id}>
                  <td>
                    <div
                      className="event-poster"
                      style={{ width: 56, height: 40, borderRadius: 6, position: 'relative' }}
                    >
                      <PosterImage url={event.posterUrl} alt="" fallbackLabel="" />
                    </div>
                  </td>
                  <td>
                    <Link href={`/admin/events/${event.id}`} className="cell-title">
                      {event.title}
                    </Link>
                    <div className="cell-sub">
                      {event.featured ? '★ Featured · ' : ''}
                      {event.ticketTypeCount} ticket type{event.ticketTypeCount === 1 ? '' : 's'}
                    </div>
                  </td>
                  <td className="muted">{event.category.name}</td>
                  <td className="small">{formatDayRange(event.startsAt, event.endsAt)}</td>
                  <td className="muted small">{event.venue.name}</td>
                  <td>
                    <span className="strong">{event.maxCapacity}</span>
                    <div className="cell-sub">from {formatMoney(event.priceFrom)}</div>
                  </td>
                  <td>
                    <StatusBadge status={event.status} />
                  </td>
                  <td>
                    <div className="row-actions">
                      <Link href={`/admin/events/${event.id}`} className="btn btn-outline btn-sm">
                        View
                      </Link>
                      {event.status !== 'CANCELLED' && (
                        <Link
                          href={`/admin/events/${event.id}/edit`}
                          className="btn btn-outline btn-sm"
                        >
                          Edit
                        </Link>
                      )}
                      {event.status === 'DRAFT' && (
                        <button
                          className="btn btn-success btn-sm"
                          onClick={() => setPending({ kind: 'publish', event })}
                        >
                          Publish
                        </button>
                      )}
                      {event.status === 'PUBLISHED' && (
                        <>
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => setPending({ kind: 'unpublish', event })}
                          >
                            Unpublish
                          </button>
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => setPending({ kind: 'cancel', event })}
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      {event.status === 'DRAFT' && (
                        <button
                          className="btn btn-outline btn-sm text-danger"
                          onClick={() => setPending({ kind: 'delete', event })}
                        >
                          Delete
                        </button>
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
        <nav className="pagination" aria-label="Pagination">
          <button
            className="page-btn"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(value - 1, 1))}
          >
            ← Prev
          </button>
          <span className="muted small">
            Page {page} of {totalPages} · {data.total} events
          </span>
          <button
            className="page-btn"
            disabled={page >= totalPages}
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
