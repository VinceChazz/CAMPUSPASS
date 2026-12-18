'use client';

import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import type { CategoryOption } from '@campuspass/shared';
import EventForm from '../../../../components/admin/EventForm';
import { useToast } from '../../../../components/Toast';
import { apiGet } from '../../../../lib/api';
import { organizerEventApi } from '../../../../lib/event-management';

export default function OrganizerNewEventPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [error, setError] = useState('');
  const [categoryError, setCategoryError] = useState('');

  useEffect(() => {
    apiGet<{ items: CategoryOption[] }>('/events/categories')
      .then((response) => setCategories(response.items))
      .catch((err) => {
        setCategories([]);
        setCategoryError(err instanceof Error ? err.message : 'Categories could not be loaded');
      });
  }, []);

  return (
    <div className="stack">
      <div className="admin-page-head">
        <div>
          <h1>Create event</h1>
          <div className="sub">
            Fill in the details below. Your event starts as a draft and is assigned to your organizer account.
          </div>
        </div>
        <button className="btn btn-outline" onClick={() => router.push('/organizer/events')}>
          ← Back to events
        </button>
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {categoryError && (
        <div className="alert alert-info">
          {categoryError}. You can still enter a custom category in the form.
        </div>
      )}

      <EventForm
        mode="create"
        categories={categories}
        eventApi={organizerEventApi}
        onSaved={(message) => {
          toast(message, 'success');
          router.push('/organizer/events');
        }}
        onError={(message) => {
          setError(message);
          toast(message, 'error');
        }}
      />
    </div>
  );
}
