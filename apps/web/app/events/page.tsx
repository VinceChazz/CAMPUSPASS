'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { CategoryOption, EventListItem, Paginated } from '@campuspass/shared';
import EventCard from '../../components/EventCard';
import EmptyState from '../../components/EmptyState';
import Footer from '../../components/Footer';
import { apiGet } from '../../lib/api';

const SORT_OPTIONS = [
  { value: 'date_asc', label: 'Date: soonest first' },
  { value: 'date_desc', label: 'Date: latest first' },
  { value: 'newest', label: 'Recently added' },
];

function EventsExplorer() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [category, setCategory] = useState(searchParams.get('category') ?? '');
  const [sort, setSort] = useState(searchParams.get('sort') ?? 'date_asc');
  const [upcoming, setUpcoming] = useState(searchParams.get('upcoming') === 'true');
  const [from, setFrom] = useState(searchParams.get('from') ?? '');
  const [to, setTo] = useState(searchParams.get('to') ?? '');
  const [page, setPage] = useState(Number(searchParams.get('page') ?? 1) || 1);

  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [data, setData] = useState<Paginated<EventListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Category chips for the filter rail.
  useEffect(() => {
    apiGet<{ items: CategoryOption[] }>('/events/categories')
      .then((response) => setCategories(response.items))
      .catch(() => undefined);
  }, []);

  const buildQuery = useCallback(
    (overrides: Record<string, string | number | boolean | undefined> = {}) => {
      const params = new URLSearchParams();
      const merged: Record<string, string | number | boolean | undefined> = {
        search,
        category,
        sort,
        upcoming,
        from,
        to,
        page,
        ...overrides,
      };
      for (const [key, value] of Object.entries(merged)) {
        if (value === '' || value === undefined || value === false) continue;
        params.set(key, String(value));
      }
      return params.toString();
    },
    [search, category, sort, upcoming, from, to, page],
  );

  // Keep the URL shareable/bookmarkable.
  useEffect(() => {
    const query = buildQuery();
    router.replace(query ? `/events?${query}` : '/events', { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, category, sort, upcoming, from, to, page]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const query = buildQuery();
    apiGet<Paginated<EventListItem>>(`/events${query ? `?${query}` : ''}`)
      .then((response) => {
        if (!cancelled) setData(response);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load events');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, category, sort, upcoming, from, to, page]);

  const resetFilters = () => {
    setSearch('');
    setCategory('');
    setSort('date_asc');
    setUpcoming(false);
    setFrom('');
    setTo('');
    setPage(1);
  };

  const totalPages = data?.totalPages ?? 1;

  return (
    <>
      <section className="dash-header">
        <div className="container">
          <h1>Discover events</h1>
          <p>Browse everything happening on campus — search, filter and find your next experience.</p>
        </div>
      </section>

      <section className="section" style={{ paddingBottom: 24 }}>
        <div className="container stack">
          <div className="toolbar">
            <div className="search-box">
              <span aria-hidden>🔍</span>
              <input
                type="search"
                placeholder="Search by event name or description…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                aria-label="Search events"
              />
            </div>

            <select
              className="select"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                setPage(1);
              }}
              aria-label="Filter by category"
            >
              <option value="">All categories</option>
              {categories.map((option) => (
                <option key={option.id} value={option.name}>
                  {option.name} ({option.eventCount})
                </option>
              ))}
            </select>

            <select
              className="select"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value);
                setPage(1);
              }}
              aria-label="Sort events"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <label className="checkbox-row" title="Only events that have not started yet">
              <input
                type="checkbox"
                checked={upcoming}
                onChange={(event) => {
                  setUpcoming(event.target.checked);
                  setPage(1);
                }}
              />
              Upcoming only
            </label>

            <div className="row" style={{ gap: 8 }}>
              <input
                className="input"
                type="date"
                value={from}
                aria-label="From date"
                onChange={(event) => {
                  setFrom(event.target.value);
                  setPage(1);
                }}
              />
              <span className="muted small">→</span>
              <input
                className="input"
                type="date"
                value={to}
                aria-label="To date"
                onChange={(event) => {
                  setTo(event.target.value);
                  setPage(1);
                }}
              />
            </div>

            <button className="btn btn-outline btn-sm" onClick={resetFilters}>
              Reset
            </button>
          </div>

          {data && !loading && (
            <div className="row-between">
              <span className="muted small">
                {data.total} event{data.total === 1 ? '' : 's'} found
                {category ? ` in ${category}` : ''}
              </span>
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}

          {loading && !data ? (
            <div className="grid-events">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="skeleton" style={{ height: 340 }} />
              ))}
            </div>
          ) : data && data.items.length === 0 ? (
            <EmptyState
              icon="🔎"
              title="No events match your filters"
              message="Try a different search term, category or date range."
              action={
                <button className="btn btn-primary" onClick={resetFilters}>
                  Clear filters
                </button>
              }
            />
          ) : data ? (
            <div className="grid-events" style={{ opacity: loading ? 0.6 : 1 }}>
              {data.items.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          ) : null}

          {data && data.totalPages > 1 && (
            <nav className="pagination" aria-label="Pagination">
              <button
                className="page-btn"
                disabled={page <= 1}
                onClick={() => setPage((value) => Math.max(value - 1, 1))}
              >
                ← Prev
              </button>
              {Array.from({ length: totalPages }, (_, index) => index + 1)
                .filter(
                  (value) =>
                    value === 1 || value === totalPages || Math.abs(value - page) <= 2,
                )
                .map((value, index, visible) => (
                  <React.Fragment key={value}>
                    {index > 0 && visible[index - 1] !== value - 1 && (
                      <span className="muted small">…</span>
                    )}
                    <button
                      className={`page-btn${value === page ? ' active' : ''}`}
                      onClick={() => setPage(value)}
                    >
                      {value}
                    </button>
                  </React.Fragment>
                ))}
              <button
                className="page-btn"
                disabled={page >= totalPages}
                onClick={() => setPage((value) => Math.min(value + 1, totalPages))}
              >
                Next →
              </button>
            </nav>
          )}
        </div>
      </section>

      <Footer />
    </>
  );
}

export default function EventsPage() {
  return (
    <Suspense
      fallback={
        <div className="loading-row" style={{ minHeight: '50vh' }}>
          <span className="spinner" /> Loading events…
        </div>
      }
    >
      <EventsExplorer />
    </Suspense>
  );
}
