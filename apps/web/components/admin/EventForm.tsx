'use client';

import React, { useMemo, useState } from 'react';
import type { CategoryOption, EventAccess, EventDetail } from '@campuspass/shared';
import type { EventManagementApi } from '../../lib/event-management';
import { adminEventApi } from '../../lib/event-management';
import {
  combineDateTime,
  formatDate,
  posterSrc,
  toDateInput,
  toTimeInput,
} from '../../lib/format';

interface TicketDraft {
  key: string;
  name: string;
  description: string;
  price: string;
  quantity: string;
  salesStart: string;
  salesEnd: string;
}

interface FormState {
  title: string;
  description: string;
  categoryName: string;
  customCategory: boolean;
  venue: string;
  venueAddress: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  maxCapacity: string;
  registrationOpens: string;
  registrationDeadline: string;
  access: EventAccess;
  featured: boolean;
  cancellationPolicy: string;
  rules: string;
  tickets: TicketDraft[];
}

type Errors = Partial<Record<string, string>>;

const newTicket = (): TicketDraft => ({
  key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  name: '',
  description: '',
  price: '0',
  quantity: '50',
  salesStart: '',
  salesEnd: '',
});

const ACCESS_OPTIONS: Array<{ value: EventAccess; title: string; description: string }> = [
  {
    value: 'INSTITUTION_ONLY',
    title: 'Institution only',
    description: 'Keep registration within your host institution’s community.',
  },
  {
    value: 'EXTERNAL_ALLOWED',
    title: 'External participants allowed',
    description: 'Welcome your campus community and participants from other institutions.',
  },
  {
    value: 'OPEN_TO_ALL',
    title: 'Open to everyone',
    description: 'Anyone can register, including people without an institutional affiliation.',
  },
];

function initialState(initial?: EventDetail): FormState {
  const schedule = initial?.schedules?.[0];
  return {
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    categoryName: initial?.category.name ?? '',
    customCategory: false,
    venue: initial?.venue.name ?? '',
    venueAddress: initial?.venue.address ?? '',
    startDate: toDateInput(schedule?.startsAt),
    startTime: toTimeInput(schedule?.startsAt),
    endDate: toDateInput(schedule?.endsAt),
    endTime: toTimeInput(schedule?.endsAt),
    maxCapacity: initial ? String(initial.maxCapacity) : '',
    registrationOpens: toDateInput(initial?.registrationOpensAt),
    registrationDeadline: toDateInput(initial?.registrationDeadline),
    access: initial?.access ?? 'INSTITUTION_ONLY',
    featured: initial?.featured ?? false,
    cancellationPolicy: initial?.cancellationPolicy ?? '',
    rules: initial?.rules ?? '',
    tickets: initial?.ticketTypes.length
      ? initial.ticketTypes.map((ticket) => ({
          key: ticket.id,
          name: ticket.name,
          description: ticket.description ?? '',
          price: String(ticket.price),
          quantity: String(ticket.capacity),
          salesStart: toDateInput(ticket.salesStartsAt),
          salesEnd: toDateInput(ticket.salesEndsAt),
        }))
      : [newTicket()],
  };
}

function validate(form: FormState): Errors {
  const errors: Errors = {};
  if (form.title.trim().length < 3) errors.title = 'Title must be at least 3 characters';
  if (form.description.trim().length < 10) {
    errors.description = 'Description must be at least 10 characters';
  }
  const category = form.customCategory ? form.categoryName : form.categoryName;
  if (!category.trim()) errors.categoryName = 'Choose or enter a category';
  if (form.venue.trim().length < 2) errors.venue = 'Venue is required';

  const start = combineDateTime(form.startDate, form.startTime);
  const end = combineDateTime(form.endDate, form.endTime);
  if (!form.startDate) errors.startDate = 'Start date is required';
  if (!form.startTime) errors.startTime = 'Start time is required';
  if (!form.endDate) errors.endDate = 'End date is required';
  if (!form.endTime) errors.endTime = 'End time is required';
  if (start && end && new Date(end) <= new Date(start)) {
    errors.endDate = 'End must be after the start';
    errors.endTime = 'End must be after the start';
  }

  const capacity = Number(form.maxCapacity);
  if (!form.maxCapacity || !Number.isInteger(capacity) || capacity < 1) {
    errors.maxCapacity = 'Capacity must be a whole number of at least 1';
  }

  if (form.registrationOpens && start && new Date(`${form.registrationOpens}T00:00`) >= new Date(start)) {
    errors.registrationOpens = 'Registration must open before the event starts';
  }
  if (form.registrationDeadline && start && new Date(`${form.registrationDeadline}T23:59`) > new Date(start)) {
    errors.registrationDeadline = 'Registration must close before the event starts';
  }
  if (
    form.registrationOpens &&
    form.registrationDeadline &&
    new Date(`${form.registrationDeadline}T23:59`) <= new Date(`${form.registrationOpens}T00:00`)
  ) {
    errors.registrationDeadline = 'Closing date must be after the opening date';
  }

  if (form.tickets.length === 0) errors.tickets = 'Add at least one ticket type';
  const seen = new Set<string>();
  form.tickets.forEach((ticket, index) => {
    const key = ticket.name.trim().toLowerCase();
    if (!ticket.name.trim()) errors[`ticket-${index}-name`] = 'Name is required';
    else if (seen.has(key)) errors[`ticket-${index}-name`] = 'Duplicate ticket name';
    else seen.add(key);

    const price = Number(ticket.price);
    if (ticket.price === '' || Number.isNaN(price) || price < 0) {
      errors[`ticket-${index}-price`] = 'Price ≥ 0';
    }
    const quantity = Number(ticket.quantity);
    if (!ticket.quantity || !Number.isInteger(quantity) || quantity < 1) {
      errors[`ticket-${index}-quantity`] = 'Qty ≥ 1';
    }
    if (ticket.salesStart && ticket.salesEnd && ticket.salesEnd < ticket.salesStart) {
      errors[`ticket-${index}-salesEnd`] = 'Ends before it starts';
    }
  });

  return errors;
}

interface Props {
  mode: 'create' | 'edit';
  initial?: EventDetail;
  categories: CategoryOption[];
  eventApi?: EventManagementApi;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

export default function EventForm({
  mode,
  initial,
  categories,
  eventApi = adminEventApi,
  onSaved,
  onError,
}: Props) {
  const [form, setForm] = useState<FormState>(() => initialState(initial));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [posterPreview, setPosterPreview] = useState<string | null>(
    posterSrc(initial?.posterUrl ?? null),
  );

  const categoryOptions = useMemo(() => {
    const names = new Set(categories.map((category) => category.name));
    if (initial && !names.has(initial.category.name)) names.add(initial.category.name);
    return Array.from(names).sort();
  }, [categories, initial]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const setTicket = (index: number, patch: Partial<TicketDraft>) => {
    setForm((current) => ({
      ...current,
      tickets: current.tickets.map((ticket, i) => (i === index ? { ...ticket, ...patch } : ticket)),
    }));
  };

  const onPosterChange = (file: File | null) => {
    setPosterFile(file);
    if (posterPreview && initial?.posterUrl && !file) {
      setPosterPreview(posterSrc(initial.posterUrl));
    }
    if (file) setPosterPreview(URL.createObjectURL(file));
    else if (!initial?.posterUrl) setPosterPreview(null);
  };

  const buildPayload = () => {
    const startsAt = combineDateTime(form.startDate, form.startTime);
    const endsAt = combineDateTime(form.endDate, form.endTime);
    return {
      title: form.title.trim(),
      description: form.description.trim(),
      categoryName: form.categoryName.trim(),
      venue: form.venue.trim(),
      venueAddress: form.venueAddress.trim() || undefined,
      startsAt,
      endsAt,
      maxCapacity: Number(form.maxCapacity),
      registrationOpensAt: form.registrationOpens
        ? combineDateTime(form.registrationOpens, '00:00')
        : undefined,
      registrationDeadline: form.registrationDeadline
        ? combineDateTime(form.registrationDeadline, '23:59')
        : undefined,
      access: form.access,
      featured: form.featured,
      cancellationPolicy: form.cancellationPolicy.trim() || undefined,
      rules: form.rules.trim() || undefined,
      ticketTypes: form.tickets.map((ticket) => ({
        name: ticket.name.trim(),
        description: ticket.description.trim() || undefined,
        price: Number(ticket.price),
        quantity: Number(ticket.quantity),
        salesStartsAt: ticket.salesStart ? combineDateTime(ticket.salesStart, '00:00') : undefined,
        salesEndsAt: ticket.salesEnd ? combineDateTime(ticket.salesEnd, '23:59') : undefined,
      })),
    };
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors = validate(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      onError('Please fix the highlighted fields');
      return;
    }

    setBusy(true);
    try {
      const payload = buildPayload();
      let eventId: string;
      let message: string;

      if (mode === 'create') {
        const created = await eventApi.create(payload);
        eventId = created.event.id;
        message = 'Event created as a draft';
      } else {
        const updated = await eventApi.update(initial!.id, payload);
        eventId = updated.event.id;
        message = 'Event updated';
      }

      if (posterFile) {
        const body = new FormData();
        body.append('file', posterFile);
        await eventApi.uploadPoster(eventId, body);
        message = mode === 'create' ? 'Event and poster created' : 'Event and poster updated';
      }

      onSaved(message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };

  const fieldError = (key: string) => (errors[key] ? <span className="error">{errors[key]}</span> : null);

  return (
    <form onSubmit={submit} noValidate className="stack">
      <div className="card card-pad">
        <h2 style={{ fontSize: 18 }}>Basics</h2>
        <div className="form-grid">
          <div className={`field span-2${errors.title ? ' invalid' : ''}`}>
            <label htmlFor="ev-title">Event title *</label>
            <input
              id="ev-title"
              className="input"
              value={form.title}
              placeholder="e.g. Spring Cultural Night 2027"
              onChange={(event) => set('title', event.target.value)}
            />
            {fieldError('title')}
          </div>

          <div className={`field span-2${errors.description ? ' invalid' : ''}`}>
            <label htmlFor="ev-description">Description *</label>
            <textarea
              id="ev-description"
              className="textarea"
              value={form.description}
              placeholder="What is this event about? Who is it for? What should attendees expect?"
              onChange={(event) => set('description', event.target.value)}
            />
            {fieldError('description')}
          </div>

          <div className={`field${errors.categoryName ? ' invalid' : ''}`}>
            <label htmlFor="ev-category">Category *</label>
            <select
              id="ev-category"
              className="select"
              value={form.customCategory ? '__custom__' : form.categoryName}
              onChange={(event) => {
                if (event.target.value === '__custom__') {
                  set('customCategory', true);
                  set('categoryName', '');
                } else {
                  set('customCategory', false);
                  set('categoryName', event.target.value);
                }
              }}
            >
              <option value="">Select a category…</option>
              {categoryOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              <option value="__custom__">＋ Custom category…</option>
            </select>
            {form.customCategory && (
              <input
                className="input mt-2"
                placeholder="Enter category name"
                value={form.categoryName}
                onChange={(event) => set('categoryName', event.target.value)}
              />
            )}
            {fieldError('categoryName')}
          </div>

          <div className={`field${errors.venue ? ' invalid' : ''}`}>
            <label htmlFor="ev-venue">Venue *</label>
            <input
              id="ev-venue"
              className="input"
              placeholder="e.g. Main Auditorium"
              value={form.venue}
              onChange={(event) => set('venue', event.target.value)}
            />
            {fieldError('venue')}
          </div>

          <div className="field">
            <label htmlFor="ev-venue-address">Venue address</label>
            <input
              id="ev-venue-address"
              className="input"
              placeholder="Block, floor, campus…"
              value={form.venueAddress}
              onChange={(event) => set('venueAddress', event.target.value)}
            />
          </div>

          <div className={`field${errors.maxCapacity ? ' invalid' : ''}`}>
            <label htmlFor="ev-capacity">Maximum capacity *</label>
            <input
              id="ev-capacity"
              className="input"
              type="number"
              min={1}
              placeholder="e.g. 500"
              value={form.maxCapacity}
              onChange={(event) => set('maxCapacity', event.target.value)}
            />
            {fieldError('maxCapacity')}
            <span className="hint">Total seats across all ticket types.</span>
          </div>

          <div className="field">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(event) => set('featured', event.target.checked)}
              />
              Feature this event on the homepage
            </label>
          </div>
        </div>
      </div>

      <div className="card card-pad">
        <h2 style={{ fontSize: 18 }}>Registration access</h2>
        <p className="muted small" style={{ marginTop: -4 }}>
          Choose who this event is intended for. You can update this setting later.
        </p>
        <fieldset className="access-fieldset">
          <legend>Who can register?</legend>
          <div className="access-option-grid">
            {ACCESS_OPTIONS.map((option) => (
              <label
                className={`access-option${form.access === option.value ? ' selected' : ''}`}
                key={option.value}
                htmlFor={`event-access-${option.value}`}
              >
                <input
                  id={`event-access-${option.value}`}
                  type="radio"
                  name="event-access"
                  value={option.value}
                  checked={form.access === option.value}
                  onChange={() => set('access', option.value)}
                />
                <span className="access-option-copy">
                  <span className="access-option-title">{option.title}</span>
                  <span className="access-option-description">{option.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="card card-pad">
        <h2 style={{ fontSize: 18 }}>Schedule &amp; registration</h2>
        <div className="form-grid">
          <div className={`field${errors.startDate || errors.startTime ? ' invalid' : ''}`}>
            <label htmlFor="ev-start-date">Start date *</label>
            <div className="row" style={{ gap: 8 }}>
              <input
                id="ev-start-date"
                className="input"
                type="date"
                value={form.startDate}
                onChange={(event) => set('startDate', event.target.value)}
              />
              <input
                className="input"
                type="time"
                aria-label="Start time"
                value={form.startTime}
                onChange={(event) => set('startTime', event.target.value)}
              />
            </div>
            {fieldError('startDate')}
            {fieldError('startTime')}
          </div>

          <div className={`field${errors.endDate || errors.endTime ? ' invalid' : ''}`}>
            <label htmlFor="ev-end-date">End date *</label>
            <div className="row" style={{ gap: 8 }}>
              <input
                id="ev-end-date"
                className="input"
                type="date"
                value={form.endDate}
                onChange={(event) => set('endDate', event.target.value)}
              />
              <input
                className="input"
                type="time"
                aria-label="End time"
                value={form.endTime}
                onChange={(event) => set('endTime', event.target.value)}
              />
            </div>
            {fieldError('endDate')}
            {fieldError('endTime')}
          </div>

          <div className={`field${errors.registrationOpens ? ' invalid' : ''}`}>
            <label htmlFor="ev-reg-opens">Registration opens</label>
            <input
              id="ev-reg-opens"
              className="input"
              type="date"
              value={form.registrationOpens}
              onChange={(event) => set('registrationOpens', event.target.value)}
            />
            {fieldError('registrationOpens')}
            <span className="hint">Optional. Leave blank to open immediately.</span>
          </div>

          <div className={`field${errors.registrationDeadline ? ' invalid' : ''}`}>
            <label htmlFor="ev-reg-deadline">Registration closes</label>
            <input
              id="ev-reg-deadline"
              className="input"
              type="date"
              value={form.registrationDeadline}
              onChange={(event) => set('registrationDeadline', event.target.value)}
            />
            {fieldError('registrationDeadline')}
          </div>
        </div>
      </div>

      <div className="card card-pad">
        <div className="row-between mb-4">
          <div>
            <h2 style={{ fontSize: 18, marginBottom: 2 }}>Ticket types *</h2>
            <span className="muted small">
              General Admission, VIP, Early Bird, Student Pass… price 0 = free ticket.
            </span>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setForm((current) => ({ ...current, tickets: [...current.tickets, newTicket()] }))}
          >
            ＋ Add ticket type
          </button>
        </div>

        {errors.tickets && <div className="alert alert-error mb-4">{errors.tickets}</div>}

        <div className="ticket-editor">
          <div className="ticket-head">
            <span>Name</span>
            <span>Description</span>
            <span>Price (₹)</span>
            <span>Quantity</span>
            <span>Sales start</span>
            <span>Sales end</span>
            <span />
          </div>
          {form.tickets.map((ticket, index) => (
            <div className="ticket-row" key={ticket.key}>
              <div className="field">
                <input
                  className="input"
                  placeholder="General Admission"
                  value={ticket.name}
                  aria-label={`Ticket ${index + 1} name`}
                  onChange={(event) => setTicket(index, { name: event.target.value })}
                />
                {fieldError(`ticket-${index}-name`)}
              </div>
              <div className="field">
                <input
                  className="input"
                  placeholder="What's included"
                  value={ticket.description}
                  aria-label={`Ticket ${index + 1} description`}
                  onChange={(event) => setTicket(index, { description: event.target.value })}
                />
              </div>
              <div className="field">
                <input
                  className="input"
                  type="number"
                  min={0}
                  step="0.01"
                  value={ticket.price}
                  aria-label={`Ticket ${index + 1} price`}
                  onChange={(event) => setTicket(index, { price: event.target.value })}
                />
                {fieldError(`ticket-${index}-price`)}
              </div>
              <div className="field">
                <input
                  className="input"
                  type="number"
                  min={1}
                  value={ticket.quantity}
                  aria-label={`Ticket ${index + 1} quantity`}
                  onChange={(event) => setTicket(index, { quantity: event.target.value })}
                />
                {fieldError(`ticket-${index}-quantity`)}
              </div>
              <div className="field">
                <input
                  className="input"
                  type="date"
                  value={ticket.salesStart}
                  aria-label={`Ticket ${index + 1} sales start`}
                  onChange={(event) => setTicket(index, { salesStart: event.target.value })}
                />
              </div>
              <div className="field">
                <input
                  className="input"
                  type="date"
                  value={ticket.salesEnd}
                  aria-label={`Ticket ${index + 1} sales end`}
                  onChange={(event) => setTicket(index, { salesEnd: event.target.value })}
                />
                {fieldError(`ticket-${index}-salesEnd`)}
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ticket type ${index + 1}`}
                disabled={form.tickets.length === 1}
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    tickets: current.tickets.filter((_, i) => i !== index),
                  }))
                }
              >
                🗑
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="card card-pad">
        <h2 style={{ fontSize: 18 }}>Poster</h2>
        <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
          <div
            className="event-poster"
            style={{ width: 220, flexShrink: 0, borderRadius: 10, border: '1px solid var(--border)' }}
          >
            {posterPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={posterPreview} alt="Poster preview" />
            ) : (
              <div className="poster-fallback">No poster yet</div>
            )}
          </div>
          <div className="stack" style={{ gap: 10, flex: 1 }}>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => onPosterChange(event.target.files?.[0] ?? null)}
            />
            <span className="muted small">
              PNG, JPEG or WebP · max 5 MB · a generated filename is used, never the original.
              {initial?.posterUrl ? ' Uploading a new file replaces the current poster.' : ''}
            </span>
            {posterFile && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => onPosterChange(null)}
              >
                Clear selected file
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="card card-pad">
        <h2 style={{ fontSize: 18 }}>Policies (optional)</h2>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="ev-cancellation">Cancellation policy</label>
            <textarea
              id="ev-cancellation"
              className="textarea"
              value={form.cancellationPolicy}
              placeholder="Refund window, transfer rules…"
              onChange={(event) => set('cancellationPolicy', event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="ev-rules">Event rules</label>
            <textarea
              id="ev-rules"
              className="textarea"
              value={form.rules}
              placeholder="ID requirements, prohibited items, dress code…"
              onChange={(event) => set('rules', event.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <span className="muted small" style={{ marginRight: 'auto' }}>
          {mode === 'create'
            ? 'New events are saved as drafts — publish from the events table when ready.'
            : initial
              ? `Editing “${initial.title}” · last updated ${formatDate(initial.updatedAt)}`
              : ''}
        </span>
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? <span className="spinner" /> : mode === 'create' ? 'Create event' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
