'use client';

import React from 'react';

interface Props {
  icon?: string;
  title: string;
  message: string;
  action?: React.ReactNode;
}

export default function EmptyState({ icon = '🎟️', title, message, action }: Props) {
  return (
    <div className="empty-state">
      <div className="icon" aria-hidden>{icon}</div>
      <h3>{title}</h3>
      <p className="mb-0">{message}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
