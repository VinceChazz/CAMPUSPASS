/** Presentation helpers shared across CampusPass screens. */

export function formatMoney(price: number | null | undefined): string {
  if (price === null || price === undefined) return '—';
  if (price === 0) return 'Free';
  return `₹${price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'TBA';
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'TBA';
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDayRange(startIso: string | null | undefined, endIso: string | null | undefined): string {
  if (!startIso) return 'Date to be announced';
  const start = new Date(startIso);
  const end = endIso ? new Date(endIso) : null;
  if (end && end.toDateString() === start.toDateString()) {
    return `${formatDate(startIso)} · ${formatTime(startIso)} – ${formatTime(endIso)}`;
  }
  if (end) {
    return `${formatDate(startIso)} ${formatTime(startIso)} → ${formatDate(endIso)} ${formatTime(endIso)}`;
  }
  return `${formatDate(startIso)} · ${formatTime(startIso)}`;
}

/** `<input type="date">` value (YYYY-MM-DD) from an ISO string. */
export function toDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `<input type="time">` value (HH:MM) from an ISO string. */
export function toTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Combine date + time inputs into an ISO timestamp (browser local time). */
export function combineDateTime(date: string, time: string): string | null {
  if (!date || !time) return null;
  const combined = new Date(`${date}T${time}`);
  return Number.isNaN(combined.getTime()) ? null : combined.toISOString();
}

export function posterSrc(posterUrl: string | null | undefined): string | null {
  if (!posterUrl) return null;
  if (/^https?:\/\//i.test(posterUrl)) return posterUrl;
  return posterUrl.startsWith('/') ? posterUrl : `/${posterUrl}`;
}
