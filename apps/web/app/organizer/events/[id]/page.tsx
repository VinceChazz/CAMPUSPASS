'use client';

import { useParams } from 'next/navigation';
import EventDetailManager from '../../../../components/EventDetailManager';
import { organizerEventApi } from '../../../../lib/event-management';

export default function OrganizerEventDetailPage() {
  const params = useParams<{ id: string }>();
  return (
    <EventDetailManager
      id={params.id}
      eventApi={organizerEventApi}
      listLabel="My events"
    />
  );
}
