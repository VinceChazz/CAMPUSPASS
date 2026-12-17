'use client';

import { useParams, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import type { CategoryOption, EventDetail } from '@campuspass/shared';
import EventForm from '../../../../../components/admin/EventForm';
import { useToast } from '../../../../../components/Toast';
import { apiGet } from '../../../../../lib/api';

export default function EditEventPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  const { toast } = useToast();

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiGet<{ event: EventDetail }>(`/admin/events/${id}`),
      apiGet<{ items: CategoryOption[] }>('/events/categories'),
    ])
      .then(([eventRes, categoryRes]) => {
        setEvent(eventRes.event);
        setCategories(categoryRes.items);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load the event'))
      .finally(() => setLoading(false));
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
        <div className="alert alert-error">{error || 'Event not found'}</div>
        <button className="btn btn-outline" style={{ alignSelf: 'flex-start' }} onClick={() => router.push('/admin/events')}>
          ← Back to events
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
        <button className="btn btn-outline" style={{ alignSelf: 'flex-start' }} onClick={() => router.push('/admin/events')}>
          ← Back to events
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
          <button className="btn btn-outline" onClick={() => router.push(`/admin/events/${event.id}`)}>
            View details
          </button>
          <button className="btn btn-outline" onClick={() => router.push('/admin/events')}>
            ← Back to events
          </button>
        </div>
      </div>

      <EventForm
        mode="edit"
        initial={event}
        categories={categories}
        onSaved={(message) => {
          toast(message, 'success');
          router.push(`/admin/events/${event.id}`);
        }}
        onError={(message) => toast(message, 'error')}
      />
    </div>
  );
}
