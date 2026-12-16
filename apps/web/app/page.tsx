'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import type { CategoryOption, EventListItem, Paginated } from '@campuspass/shared';
import EventCard from '../components/EventCard';
import EmptyState from '../components/EmptyState';
import Footer from '../components/Footer';
import { apiGet } from '../lib/api';
import { useAuth } from '../lib/auth';

export default function HomePage() {
  const router = useRouter();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [featured, setFeatured] = useState<EventListItem[] | null>(null);
  const [upcoming, setUpcoming] = useState<EventListItem[] | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [featuredRes, upcomingRes, categoryRes] = await Promise.all([
          apiGet<{ items: EventListItem[] }>('/events/featured'),
          apiGet<Paginated<EventListItem>>('/events?upcoming=true&sort=date_asc&pageSize=6'),
          apiGet<{ items: CategoryOption[] }>('/events/categories'),
        ]);
        if (cancelled) return;
        setFeatured(featuredRes.items);
        setUpcoming(upcomingRes.items);
        setCategories(categoryRes.items.filter((category) => category.eventCount > 0));
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load events');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const query = search.trim();
    router.push(query ? `/events?search=${encodeURIComponent(query)}` : '/events');
  };

  const totalUpcoming = upcoming?.length ?? 0;

  return (
    <>
      <section className="hero">
        <div className="container">
          <span className="eyebrow" style={{ color: 'var(--blue-400)' }}>
            Your campus. Your moment.
          </span>
          <h1>
            Every fest, talk and hackathon — <span className="accent">in one pass.</span>
          </h1>
          <p className="hero-sub">
            CampusPass brings the best of campus life together: discover events, check ticket
            availability and keep your whole semester of experiences in one place.
          </p>

          <form className="hero-search" onSubmit={submitSearch} role="search">
            <input
              type="search"
              placeholder="Search events, fests, workshops…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search events"
            />
            <button type="submit" className="btn btn-primary">Search events</button>
          </form>

          <div className="hero-stats">
            <div className="hero-stat">
              <strong>{categories.length || '—'}</strong>
              <span>event categories</span>
            </div>
            <div className="hero-stat">
              <strong>{totalUpcoming || '—'}</strong>
              <span>upcoming events</span>
            </div>
            <div className="hero-stat">
              <strong>{featured?.length ?? '—'}</strong>
              <span>featured this season</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Handpicked</span>
              <h2>Featured events</h2>
              <p>Highlights chosen by the CampusPass events team.</p>
            </div>
            <Link href="/events" className="btn btn-outline">Browse all →</Link>
          </div>

          {error ? (
            <div className="alert alert-error">{error}</div>
          ) : featured === null ? (
            <div className="grid-events">
              {[0, 1, 2].map((index) => (
                <div key={index} className="skeleton" style={{ height: 340 }} />
              ))}
            </div>
          ) : featured.length === 0 ? (
            <EmptyState
              icon="✨"
              title="No featured events yet"
              message="Mark events as featured from the admin console and they will appear here."
            />
          ) : (
            <div className="grid-events">
              {featured.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Don&apos;t miss out</span>
              <h2>Upcoming events</h2>
              <p>What&apos;s next on campus, in date order.</p>
            </div>
            <Link href="/events?upcoming=true" className="btn btn-outline">See schedule →</Link>
          </div>

          {upcoming === null ? (
            <div className="grid-events">
              {[0, 1, 2].map((index) => (
                <div key={index} className="skeleton" style={{ height: 340 }} />
              ))}
            </div>
          ) : upcoming.length === 0 ? (
            <EmptyState
              icon="📅"
              title="Nothing scheduled yet"
              message="Published events with future dates will show up here."
              action={
                <Link href="/events" className="btn btn-primary">Explore all events</Link>
              }
            />
          ) : (
            <div className="grid-events">
              {upcoming.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Find your scene</span>
              <h2>Event categories</h2>
              <p>Browse by what you love.</p>
            </div>
          </div>
          <div className="chip-row">
            {categories.map((category) => (
              <Link
                key={category.id}
                href={`/events?category=${encodeURIComponent(category.name)}`}
                className="chip"
              >
                {category.name}
                <span className="count">{category.eventCount}</span>
              </Link>
            ))}
            {categories.length === 0 && !error && (
              <span className="muted small">Categories load once events are published.</span>
            )}
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div
            className="card card-pad"
            style={{
              background: 'linear-gradient(135deg, var(--navy-900), var(--navy-700))',
              color: '#fff',
              border: 0,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 20,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <h2 style={{ marginBottom: 6 }}>Ready for the next big thing?</h2>
              <p style={{ margin: 0, color: '#b9c8de' }}>
                {user
                  ? 'Your dashboard keeps your events and tickets together.'
                  : 'Create a free account to follow your campus like never before.'}
              </p>
            </div>
            <div className="row">
              <Link href="/events" className="btn btn-primary btn-lg">Explore events</Link>
              {!user && (
                <Link href="/register" className="btn btn-ghost-light btn-lg">
                  Create account
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </>
  );
}
