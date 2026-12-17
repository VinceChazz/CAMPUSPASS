'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import type { EventDetail } from '@campuspass/shared';
import PosterImage from '../../../components/PosterImage';
import StatusBadge from '../../../components/StatusBadge';
import ConfirmDialog from '../../../components/ConfirmDialog';
import Footer from '../../../components/Footer';
import { useToast } from '../../../components/Toast';
import { apiGet } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import {
  formatDateTime,
  formatDayRange,
  formatMoney,
} from '../../../lib/format';

export default function EventDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { user } = useAuth();
  const { toast } = useToast();

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState('');
  const [registerOpen, setRegisterOpen] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    apiGet<{ event: EventDetail }>(`/events/${id}`)
      .then((response) => {
        if (!cancelled) setEvent(response.event);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err && (err as { status?: number }).status === 404) setNotFound(true);
        else setError(err instanceof Error ? err.message : 'Failed to load the event');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="loading-row" style={{ minHeight: '60vh' }}>
        <span className="spinner" /> Loading event…
      </div>
    );
  }

  if (notFound) {
    return (
      <>
        <div className="protected-guard">
          <div>
            <div style={{ fontSize: 46 }}>🕵️</div>
            <h2>Event not found</h2>
            <p className="muted">
              This event does not exist or is not currently open for registration.
            </p>
            <Link href="/events" className="btn btn-primary">Browse events</Link>
          </div>
        </div>
        <Footer />
      </>
    );
  }

  if (error || !event) {
    return (
      <div className="protected-guard">
        <div>
          <div className="alert alert-error">{error || 'Something went wrong'}</div>
          <div className="mt-4">
            <button className="btn btn-outline" onClick={() => window.location.reload()}>
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  const soldPercent = (ticketType: EventDetail['ticketTypes'][number]) =>
    ticketType.capacity > 0
      ? Math.min(Math.round((ticketType.soldCount / ticketType.capacity) * 100), 100)
      : 0;

  return (
    <>
      <section className="detail-hero">
        <div className="container">
          <div className="detail-badges">
            <span className="badge badge-blue">{event.category.name}</span>
            <StatusBadge status={event.status} />
            {event.featured && <span className="badge badge-solid-blue">Featured</span>}
            {event.isFree && <span className="badge badge-green">Free event</span>}
          </div>
          <h1>{event.title}</h1>
          <div className="row" style={{ color: '#b9c8de', gap: 18 }}>
            <span>📅 {formatDayRange(event.startsAt, event.endsAt)}</span>
            <span>📍 {event.venue.name}</span>
            <span>
              🎟️ {event.soldOut ? 'Sold out' : `${event.totalTicketsRemaining} tickets left`}
            </span>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 34 }}>
        <div className="container detail-grid">
          <div className="stack">
            <div className="detail-poster">
              <PosterImage
                url={event.posterUrl}
                alt={`${event.title} poster`}
                fallbackLabel={event.category.name}
              />
            </div>

            <div className="card card-pad">
              <h2 style={{ fontSize: 21 }}>About this event</h2>
              <p style={{ whiteSpace: 'pre-wrap', color: 'var(--muted)', marginBottom: 0 }}>
                {event.description}
              </p>
            </div>

            <div className="card card-pad">
              <h2 style={{ fontSize: 21 }}>Tickets</h2>
              <p className="muted small">
                {event.registrationDeadline
                  ? `Registration closes ${formatDateTime(event.registrationDeadline)}.`
                  : 'Registration closes when the event starts.'}
                {event.registrationOpensAt
                  ? ` Registration opened ${formatDateTime(event.registrationOpensAt)}.`
                  : ''}
              </p>
              <div className="table-wrap" style={{ boxShadow: 'none' }}>
                <table className="ticket-table" style={{ minWidth: 560 }}>
                  <thead>
                    <tr>
                      <th>Ticket</th>
                      <th>Price</th>
                      <th>Availability</th>
                      <th>Sales window</th>
                    </tr>
                  </thead>
                  <tbody>
                    {event.ticketTypes.map((ticket) => {
                      const percent = soldPercent(ticket);
                      return (
                        <tr key={ticket.id}>
                          <td>
                            <div className="strong">{ticket.name}</div>
                            {ticket.description && (
                              <div className="cell-sub">{ticket.description}</div>
                            )}
                          </td>
                          <td>
                            <span className={`price-tag${ticket.price === 0 ? ' free' : ''}`}>
                              {formatMoney(ticket.price)}
                            </span>
                          </td>
                          <td>
                            <div className="capacity-bar">
                              <span style={{ width: `${percent}%` }} />
                            </div>
                            <div className="progress-note mt-2">
                              {ticket.remaining > 0
                                ? `${ticket.remaining} of ${ticket.capacity} left`
                                : 'Sold out'}
                            </div>
                          </td>
                          <td className="small muted">
                            {ticket.salesOpen ? (
                              <span className="text-success strong">On sale</span>
                            ) : (
                              <span className="text-danger strong">Closed</span>
                            )}
                            <div>
                              {ticket.salesStartsAt && <>from {formatDateTime(ticket.salesStartsAt)}</>}
                              {ticket.salesStartsAt && ticket.salesEndsAt && ' · '}
                              {ticket.salesEndsAt && <>until {formatDateTime(ticket.salesEndsAt)}</>}
                              {!ticket.salesStartsAt && !ticket.salesEndsAt && 'No window set'}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {(event.rules || event.cancellationPolicy) && (
              <div className="card card-pad">
                {event.rules && (
                  <>
                    <h2 style={{ fontSize: 21 }}>Event rules</h2>
                    <p style={{ whiteSpace: 'pre-wrap', color: 'var(--muted)' }}>{event.rules}</p>
                  </>
                )}
                {event.cancellationPolicy && (
                  <>
                    <h2 style={{ fontSize: 21 }}>Cancellation policy</h2>
                    <p style={{ whiteSpace: 'pre-wrap', color: 'var(--muted)', marginBottom: 0 }}>
                      {event.cancellationPolicy}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          <aside className="stack sticky-cta">
            <div className="card card-pad">
              <h2 style={{ fontSize: 19 }}>Event details</h2>
              <div className="info-list">
                <div className="info-item">
                  <span className="ico">📅</span>
                  <div>
                    <div className="label">When</div>
                    <div className="value">{formatDayRange(event.startsAt, event.endsAt)}</div>
                  </div>
                </div>
                <div className="info-item">
                  <span className="ico">📍</span>
                  <div>
                    <div className="label">Where</div>
                    <div className="value">{event.venue.name}</div>
                    {event.venue.address && <div className="cell-sub">{event.venue.address}</div>}
                  </div>
                </div>
                <div className="info-item">
                  <span className="ico">👤</span>
                  <div>
                    <div className="label">Organiser</div>
                    <div className="value">CampusPass {event.category.name} Committee</div>
                    <div className="cell-sub">Hosted at {event.venue.name}</div>
                  </div>
                </div>
                <div className="info-item">
                  <span className="ico">🎟️</span>
                  <div>
                    <div className="label">Capacity</div>
                    <div className="value">
                      {event.maxCapacity} seats · {event.totalTicketsRemaining} available
                    </div>
                  </div>
                </div>
                {event.registrationDeadline && (
                  <div className="info-item">
                    <span className="ico">⏳</span>
                    <div>
                      <div className="label">Registration deadline</div>
                      <div className="value">{formatDateTime(event.registrationDeadline)}</div>
                    </div>
                  </div>
                )}
              </div>

              <hr className="divider" />

              <button
                className="btn btn-primary btn-lg btn-block"
                disabled={event.soldOut}
                onClick={() => setRegisterOpen(true)}
              >
                {event.soldOut ? 'Sold out' : 'Register / Get tickets'}
              </button>
              <p className="muted small" style={{ textAlign: 'center', margin: '12px 0 0' }}>
                {event.isFree ? 'Free entry · ' : `From ${formatMoney(event.priceFrom)} · `}
                secure checkout arrives in Phase 3
              </p>
            </div>

            <div className="card card-pad">
              <div className="row" style={{ gap: 10 }}>
                <StatusBadge status={event.status} />
                <span className="muted small">
                  {event.status === 'PUBLISHED'
                    ? 'This event is open for registration.'
                    : 'This event is not open for registration.'}
                </span>
              </div>
            </div>
          </aside>
        </div>
      </section>

      <ConfirmDialog
        open={registerOpen}
        title="Booking opens in Phase 3"
        message={
          <>
            Online booking, payments and digital tickets are coming in the next CampusPass release.
            {user ? (
              <>
                {' '}
                You&apos;re signed in as <strong>{user.email}</strong> — your registration will
                appear on your dashboard once booking goes live.
              </>
            ) : (
              ' Create an account now so your bookings land in your dashboard the moment it opens.'
            )}
          </>
        }
        confirmLabel={user ? 'Got it' : 'Create account'}
        cancelLabel="Close"
        onConfirm={() => {
          setRegisterOpen(false);
          if (!user) window.location.href = '/register';
          else toast('Booking will be available soon — Phase 3.', 'info');
        }}
        onCancel={() => setRegisterOpen(false)}
      />

      <Footer />
    </>
  );
}
