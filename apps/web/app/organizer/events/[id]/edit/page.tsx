'use client';

import { useParams, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import type { CategoryOption, EventDetail } from '@campuspass/shared';
import EventForm from '../../../../../components/admin/EventForm';
import { useToast } from '../../../../../components/Toast';
import { ApiRequestError, apiGet } from '../../../../../lib/api';
import { organizerEventApi } from '../../../../../lib/event-management';

function eventLoadError(error: unknown): string {
  if (error instanceof ApiRequestError && error.status === 404) {
    return 'Event not found in your organizer workspace.';
  }
  if (error instanceof ApiRequestError && error.status === 403) {
    return 'Your account does not have permission to edit this event.';
  }
  return error instanceof Error ? error.message : 'Failed to load the event';
}

export default function OrganizerEditEventPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  const { toast } = useToast();

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [error, setError] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setCategoryError('');
    setEvent(null);
    setCategories([]);

    organizerEventApi.detail(id)
      .then((response) => active && setEvent(response.event))
      .catch((err) => active && setError(eventLoadError(err)))
      .finally(() => active && setLoading(false));

    apiGet<{ items: CategoryOption[] }>('/events/categories')
      .then((response) => active && setCategories(response.items))
      .catch((err) => {
        if (!active) return;
        setCategories([]);
        setCategoryError(err instanceof Error ? err.message : 'Categories could not be loaded');
      });

    return () => {
      active = false;
    };
  }, [id]);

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
        <div className="alert alert-error" role="alert">{error || 'Event not found'}</div>
        <button
          className="btn btn-outline"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => router.push('/organizer/events')}
        >
          ← Back to your events
        </button>
      </div>
    );
  }

  if (event.status === 'CANCELLED') {
    return (
      <div className="stack">
        <div className="alert alert-error">
          Cancelled events cannot be edited. Create a new event instead.
        </div>
        <button
          className="btn btn-outline"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => router.push('/organizer/events')}
        >
          ← Back to your events
        </button>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="admin-page-head">
        <div>
          <h1>Edit event</h1>
          <div className="sub">Updating “{event.title}”</div>
        </div>
        <div className="row">
          <button className="btn btn-outline" onClick={() => router.push(`/organizer/events/${event.id}`)}>
            View details
          </button>
          <button className="btn btn-outline" onClick={() => router.push('/organizer/events')}>
            ← Back to events
          </button>
        </div>
      </div>

      {categoryError && (
        <div className="alert alert-info">
          {categoryError}. Your current category remains selected; you can also enter a custom one.
        </div>
      )}

      <EventForm
        mode="edit"
        initial={event}
        categories={categories}
        eventApi={organizerEventApi}
        onSaved={(message) => {
          toast(message, 'success');
          router.push(`/organizer/events/${event.id}`);
        }}
        onError={(message) => toast(message, 'error')}
      />
    </div>
  );
}
