'use client';

import { useParams } from 'next/navigation';
import EventDetailManager from '../../../../components/EventDetailManager';
import { adminEventApi } from '../../../../lib/event-management';

export default function AdminEventDetailPage() {
  const params = useParams<{ id: string }>();
  return <EventDetailManager id={params.id} eventApi={adminEventApi} />;
}
