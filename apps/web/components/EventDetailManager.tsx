'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import type { EventDetail } from '@campuspass/shared';
import EventAccessBadge, { eventAccessDetails } from './EventAccessBadge';
import ConfirmDialog from './ConfirmDialog';
import PosterImage from './PosterImage';
import StatusBadge from './StatusBadge';
import { useToast } from './Toast';
import type { EventManagementApi, EventManagementAction } from '../lib/event-management';
import { formatDateTime, formatDayRange, formatMoney } from '../lib/format';

type Action = EventManagementAction | 'delete' | 'remove-poster';

interface Props {
  id: string;
  eventApi: EventManagementApi;
  listLabel?: string;
}

export default function EventDetailManager({ id, eventApi, listLabel = 'All events' }: Props) {
  const router = useRouter();
  const { toast } = useToast();

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    eventApi.detail(id)
      .then((response) => setEvent(response.event))
      .catch((err) => {
        setEvent(null);
        setError(err instanceof Error ? err.message : 'Failed to load the event');
      })
      .finally(() => setLoading(false));
  }, [eventApi, id]);

  useEffect(() => {
    load();
  }, [load]);

  const runAction = async () => {
    if (!pending || !event) return;
    setBusy(true);
    try {
      if (pending === 'delete') {
        await eventApi.remove(event.id);
        toast('Draft deleted', 'success');
        router.push(eventApi.basePath);
        return;
      }
      if (pending === 'remove-poster') {
        await eventApi.removePoster(event.id);
        toast('Poster removed', 'success');
      } else {
        await eventApi.setStatus(event.id, pending);
        toast(
          pending === 'publish'
            ? 'Event published — now visible to students'
            : pending === 'unpublish'
              ? 'Event unpublished — back to draft'
              : 'Event cancelled',
          'success',
        );
      }
      setPending(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Action failed', 'error');
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  const onPosterUpload = async (file: File | null) => {
    if (!file || !event) return;
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      await eventApi.uploadPoster(event.id, body);
      toast('Poster uploaded', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="loading-row">
        <span className="spinner" /> Loading event…
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="stack">
        <div className="alert alert-error">{error || 'Event not found'}</div>
        <Link href={eventApi.basePath} className="btn btn-outline" style={{ alignSelf: 'flex-start' }}>
          ← Back to events
        </Link>
      </div>
    );
  }

  const dialog = (() => {
    switch (pending) {
      case 'publish':
        return {
          title: `Publish “${event.title}”?`,
          message: 'Students will see this event immediately on the homepage and discovery.',
          confirm: 'Publish event',
          danger: false,
        };
      case 'unpublish':
        return {
          title: `Unpublish “${event.title}”?`,
          message: 'The event returns to draft and is removed from every public listing.',
          confirm: 'Unpublish',
          danger: false,
        };
      case 'cancel':
        return {
          title: `Cancel “${event.title}”?`,
          message:
            'This hides the event from students permanently — cancelled events cannot be re-edited or re-published.',
          confirm: 'Cancel event',
          danger: true,
        };
      case 'delete':
        return {
          title: `Delete “${event.title}”?`,
          message: 'Permanently removes this draft and its ticket types. This cannot be undone.',
          confirm: 'Delete draft',
          danger: true,
        };
      case 'remove-poster':
        return {
          title: 'Remove poster?',
          message: 'The current poster file will be deleted and the event falls back to a gradient placeholder.',
          confirm: 'Remove poster',
          danger: true,
        };
      default:
        return { title: '', message: '', confirm: '', danger: false };
    }
  })();

  const soldTotal = event.ticketTypes.reduce((sum, ticket) => sum + ticket.soldCount, 0);
  const capacityLeft = event.ticketTypes.reduce((sum, ticket) => sum + ticket.remaining, 0);
  const accessDetails = eventAccessDetails(event.access);

  return (
    <div className="stack">
      <div className="admin-page-head">
        <div>
          <div className="row" style={{ gap: 10 }}>
            <h1 style={{ marginBottom: 0 }}>{event.title}</h1>
            <StatusBadge status={event.status} />
            <EventAccessBadge access={event.access} />
            {event.featured && <span className="badge badge-solid-blue">Featured</span>}
          </div>
          <div className="sub">
            {event.category.name} · {formatDayRange(event.startsAt, event.endsAt)} · {event.venue.name}
          </div>
        </div>
        <div className="row">
          <Link href={eventApi.basePath} className="btn btn-outline">← {listLabel}</Link>
          {event.status !== 'CANCELLED' && (
            <Link href={`${eventApi.basePath}/${event.id}/edit`} className="btn btn-outline">
              Edit
            </Link>
          )}
          {event.status === 'DRAFT' && (
            <button className="btn btn-success" onClick={() => setPending('publish')}>
              Publish
            </button>
          )}
          {event.status === 'PUBLISHED' && (
            <>
              <button className="btn btn-outline" onClick={() => setPending('unpublish')}>
                Unpublish
              </button>
              <button className="btn btn-outline text-danger" onClick={() => setPending('cancel')}>
                Cancel event
              </button>
            </>
          )}
          {event.status === 'DRAFT' && (
            <button className="btn btn-danger" onClick={() => setPending('delete')}>
              Delete draft
            </button>
          )}
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="label">Capacity</div>
          <div className="value">{event.maxCapacity}</div>
          <div className="sub">maximum seats</div>
        </div>
        <div className="stat-card accent">
          <div className="label">Tickets left</div>
          <div className="value">{capacityLeft}</div>
          <div className="sub">across all ticket types</div>
        </div>
        <div className="stat-card success">
          <div className="label">Sold</div>
          <div className="value">{soldTotal}</div>
          <div className="sub">Phase 3 tracks bookings</div>
        </div>
        <div className="stat-card">
          <div className="label">Price from</div>
          <div className="value" style={{ fontSize: 24, paddingTop: 6 }}>
            {formatMoney(event.priceFrom)}
          </div>
          <div className="sub">{event.isFree ? 'free event' : `${event.ticketTypes.length} ticket types`}</div>
        </div>
      </div>

      <div className="detail-grid">
        <div className="stack">
          <div className="card card-pad">
            <div className="row-between mb-4">
              <h2 style={{ fontSize: 18, margin: 0 }}>Poster</h2>
              <div className="row" style={{ gap: 8 }}>
                <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
                  {uploading ? 'Uploading…' : event.posterUrl ? 'Replace poster' : 'Upload poster'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    disabled={uploading}
                    onChange={(changeEvent) => onPosterUpload(changeEvent.target.files?.[0] ?? null)}
                  />
                </label>
                {event.posterUrl && (
                  <button
                    className="btn btn-outline btn-sm text-danger"
                    onClick={() => setPending('remove-poster')}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
            <div className="detail-poster">
              <PosterImage url={event.posterUrl} alt={`${event.title} poster`} fallbackLabel={event.category.name} />
            </div>
            {event.posterUrl && (
              <div className="muted small mt-2">
                Stored at <code>{event.posterUrl}</code>
              </div>
            )}
          </div>

          <div className="card card-pad">
            <h2 style={{ fontSize: 18 }}>Description</h2>
            <p style={{ whiteSpace: 'pre-wrap', color: 'var(--muted)', marginBottom: 0 }}>
              {event.description}
            </p>
          </div>

          <div className="card card-pad">
            <h2 style={{ fontSize: 18 }}>Ticket types</h2>
            <div className="table-wrap" style={{ boxShadow: 'none' }}>
              <table className="ticket-table" style={{ minWidth: 620 }}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Price</th>
                    <th>Qty</th>
                    <th>Sold</th>
                    <th>Remaining</th>
                    <th>Sales window</th>
                  </tr>
                </thead>
                <tbody>
                  {event.ticketTypes.map((ticket) => (
                    <tr key={ticket.id}>
                      <td>
                        <div className="strong">{ticket.name}</div>
                        {ticket.description && <div className="cell-sub">{ticket.description}</div>}
                      </td>
                      <td>{formatMoney(ticket.price)}</td>
                      <td>{ticket.capacity}</td>
                      <td>{ticket.soldCount}</td>
                      <td className={ticket.remaining === 0 ? 'text-danger strong' : 'strong'}>
                        {ticket.remaining}
                      </td>
                      <td className="small muted">
                        {ticket.salesStartsAt || ticket.salesEndsAt ? (
                          <>
                            {ticket.salesStartsAt && formatDateTime(ticket.salesStartsAt)}
                            {ticket.salesStartsAt && ticket.salesEndsAt && ' → '}
                            {ticket.salesEndsAt && formatDateTime(ticket.salesEndsAt)}
                          </>
                        ) : (
                          'Always on sale'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {(event.rules || event.cancellationPolicy) && (
            <div className="card card-pad">
              {event.rules && (
                <>
                  <h2 style={{ fontSize: 18 }}>Rules</h2>
                  <p style={{ whiteSpace: 'pre-wrap', color: 'var(--muted)' }}>{event.rules}</p>
                </>
              )}
              {event.cancellationPolicy && (
                <>
                  <h2 style={{ fontSize: 18 }}>Cancellation policy</h2>
                  <p style={{ whiteSpace: 'pre-wrap', color: 'var(--muted)', marginBottom: 0 }}>
                    {event.cancellationPolicy}
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        <aside className="stack">
          <div className="card card-pad">
            <h2 style={{ fontSize: 18 }}>Schedule</h2>
            <div className="info-list">
              <div className="info-item">
                <span className="ico">📅</span>
                <div>
                  <div className="label">Event window</div>
                  <div className="value">{formatDayRange(event.startsAt, event.endsAt)}</div>
                </div>
              </div>
              <div className="info-item">
                <span className="ico">📝</span>
                <div>
                  <div className="label">Registration</div>
                  <div className="value">
                    {event.registrationOpensAt
                      ? `Opens ${formatDateTime(event.registrationOpensAt)}`
                      : 'Opens immediately'}
                  </div>
                  <div className="cell-sub">
                    {event.registrationDeadline
                      ? `Closes ${formatDateTime(event.registrationDeadline)}`
                      : 'Closes at event start'}
                  </div>
                </div>
              </div>
              <div className="info-item">
                <span className="ico">📍</span>
                <div>
                  <div className="label">Venue</div>
                  <div className="value">{event.venue.name}</div>
                  {event.venue.address && <div className="cell-sub">{event.venue.address}</div>}
                </div>
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="row-between mb-4">
              <h2 style={{ fontSize: 18, margin: 0 }}>Registration access</h2>
              <EventAccessBadge access={event.access} />
            </div>
            <p className="muted mb-0">{accessDetails.description}</p>
          </div>

          <div className="card card-pad">
            <h2 style={{ fontSize: 18 }}>Record</h2>
            <div className="muted small stack" style={{ gap: 8 }}>
              <div>
                <strong>ID:</strong> <code>{event.id}</code>
              </div>
              <div>
                <strong>Slug:</strong> <code>{event.slug}</code>
              </div>
              <div>
                <strong>Created:</strong> {formatDateTime(event.createdAt)}
              </div>
              <div>
                <strong>Updated:</strong> {formatDateTime(event.updatedAt)}
              </div>
            </div>
            <hr className="divider" />
            <div className="alert alert-info mb-0">
              {event.status === 'PUBLISHED'
                ? 'Live on the public site.'
                : event.status === 'DRAFT'
                  ? 'Hidden from students until published.'
                  : 'Cancelled — permanently hidden from students.'}
            </div>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={dialog.title}
        message={dialog.message}
        confirmLabel={dialog.confirm}
        danger={dialog.danger}
        busy={busy}
        onConfirm={runAction}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
