import type { EventAccess } from '@campuspass/shared';

const ACCESS_DETAILS: Record<EventAccess, { label: string; description: string }> = {
  INSTITUTION_ONLY: {
    label: 'Institution only',
    description: 'Registration is intended for people from the host institution.',
  },
  EXTERNAL_ALLOWED: {
    label: 'External participants allowed',
    description: 'People from the host institution and other institutions may register.',
  },
  OPEN_TO_ALL: {
    label: 'Open to everyone',
    description: 'Anyone may register, including people without an institutional affiliation.',
  },
};

export function eventAccessDetails(access: EventAccess | null | undefined) {
  return ACCESS_DETAILS[access ?? 'INSTITUTION_ONLY'];
}

export default function EventAccessBadge({ access }: { access: EventAccess | null | undefined }) {
  const details = eventAccessDetails(access);
  return (
    <span className="badge badge-blue" title={details.description}>
      {details.label}
    </span>
  );
}
