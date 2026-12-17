'use client';

import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import type { CategoryOption } from '@campuspass/shared';
import EventForm from '../../../../components/admin/EventForm';
import { useToast } from '../../../../components/Toast';
import { apiGet } from '../../../../lib/api';

export default function NewEventPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiGet<{ items: CategoryOption[] }>('/events/categories')
      .then((response) => setCategories(response.items))
      .catch(() => setCategories([]));
  }, []);

  return (
    <div className="stack">
      <div className="admin-page-head">
        <div>
          <h1>Create event</h1>
          <div className="sub">
            Fill in the details below. The event starts as a draft — publish it when it&apos;s ready.
          </div>
        </div>
        <button className="btn btn-outline" onClick={() => router.push('/admin/events')}>
          ← Back to events
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <EventForm
        mode="create"
        categories={categories}
        onSaved={(message) => {
          toast(message, 'success');
          router.push('/admin/events');
        }}
        onError={(message) => {
          setError(message);
          toast(message, 'error');
        }}
      />
    </div>
  );
}
