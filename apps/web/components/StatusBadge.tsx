'use client';

import React from 'react';

type Kind = 'DRAFT' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED' | string;

const STYLE: Record<string, string> = {
  DRAFT: 'badge-gray',
  PUBLISHED: 'badge-green',
  CANCELLED: 'badge-red',
  COMPLETED: 'badge-navy',
  CONFIRMED: 'badge-green',
  PENDING: 'badge-amber',
  USED: 'badge-navy',
  REFUNDED: 'badge-gray',
  EXPIRED: 'badge-gray',
  FREE: 'badge-blue',
};

const LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

export default function StatusBadge({ status, label }: { status: Kind; label?: string }) {
  return <span className={`badge ${STYLE[status] ?? 'badge-gray'}`}>{label ?? LABEL[status] ?? status}</span>;
}
