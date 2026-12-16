'use client';

import Link from 'next/link';
import React from 'react';
import type { EventListItem } from '@campuspass/shared';
import PosterImage from './PosterImage';
import StatusBadge from './StatusBadge';
import { formatDayRange, formatMoney } from '../lib/format';

function Availability({ event }: { event: EventListItem }) {
  if (event.soldOut) return <span className="availability sold-out">Sold out</span>;
  if (event.ticketsRemaining <= 10) {
    return <span className="availability low">{event.ticketsRemaining} tickets left</span>;
  }
  return <span className="availability">{event.ticketsRemaining} tickets available</span>;
}

export default function EventCard({ event, showStatus = false }: { event: EventListItem; showStatus?: boolean }) {
  return (
    <Link href={`/events/${event.id}`} className="event-card">
      <div className="event-poster">
        <PosterImage
          url={event.posterUrl}
          alt={`${event.title} poster`}
          fallbackLabel={event.category.name}
        />
        <span className="badge-float">
          {showStatus ? (
            <StatusBadge status={event.status} />
          ) : event.featured ? (
            <span className="badge badge-solid-blue">Featured</span>
          ) : (
            <span className="badge badge-navy">{event.category.name}</span>
          )}
        </span>
      </div>
      <div className="event-card-body">
        <div className="row" style={{ gap: 8 }}>
          {showStatus ? <span className="badge badge-blue">{event.category.name}</span> : null}
          {event.soldOut && !showStatus ? <span className="badge badge-red">Sold out</span> : null}
        </div>
        <h3>{event.title}</h3>
        <div className="event-meta">
          <span className="event-meta-row">📅 {formatDayRange(event.startsAt, event.endsAt)}</span>
          <span className="event-meta-row">📍 {event.venue.name}</span>
        </div>
        <p className="event-excerpt">{event.excerpt}</p>
        <div className="event-card-foot">
          <span className={`price-tag${event.isFree ? ' free' : ''}`}>
            {event.isFree ? 'Free' : `From ${formatMoney(event.priceFrom)}`}
          </span>
          <Availability event={event} />
        </div>
      </div>
    </Link>
  );
}
