import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/api.js';
import { Feedback, Loading } from '../components/SiteLayout.jsx';
import { formatDate, formatMoney } from '../lib/format.js';

export default function Home() {
  const [events, setEvents] = useState([]);
  const [cities, setCities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({
    q: '',
    city: '',
    from: '',
    to: '',
    maxPrice: '',
    sortBy: 'date',
  });

  useEffect(() => {
    api.listEvents()
      .then((results) => {
        setEvents(results);
        setCities([...new Set(results.map((event) => event.city))].sort());
      })
      .catch((cause) => setError(cause.message))
      .finally(() => setLoading(false));
  }, []);

  function updateFilter(event) {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function searchEvents(event) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const maxPriceCents = filters.maxPrice === '' ? undefined : Math.round(Number(filters.maxPrice) * 100);
      if (maxPriceCents !== undefined && (!Number.isFinite(maxPriceCents) || maxPriceCents < 0)) {
        setError('Enter a valid maximum ticket price.');
        return;
      }
      const results = await api.listEvents({
        q: filters.q,
        city: filters.city,
        from: filters.from,
        to: filters.to,
        maxPriceCents,
        sortBy: filters.sortBy,
      });
      setEvents(results);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <section className="hero">
        <p className="eyebrow">Make room for a good story</p>
        <h1>Find your next<br /><span>great experience.</span></h1>
        <p>Discover gatherings, ideas and nights out worth remembering.</p>
      </section>

      <section className="content-section" aria-labelledby="events-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">The event calendar</p>
            <h2 id="events-title">Explore events</h2>
          </div>
          <span className="muted">{events.length} {events.length === 1 ? 'event' : 'events'}</span>
        </div>
        <form className="filter-panel" onSubmit={searchEvents} role="search">
          <label>
            Search events or venues
            <input name="q" onChange={updateFilter} placeholder="e.g. live music" value={filters.q} />
          </label>
          <label>
            City
            <select name="city" onChange={updateFilter} value={filters.city}>
              <option value="">All cities</option>
              {cities.map((city) => <option key={city} value={city}>{city}</option>)}
            </select>
          </label>
          <label>
            From
            <input name="from" onChange={updateFilter} type="date" value={filters.from} />
          </label>
          <label>
            To
            <input name="to" onChange={updateFilter} type="date" value={filters.to} />
          </label>
          <label>
            Max price (₦)
            <input min="0" name="maxPrice" onChange={updateFilter} step="0.01" type="number" value={filters.maxPrice} />
          </label>
          <label>
            Sort by
            <select name="sortBy" onChange={updateFilter} value={filters.sortBy}>
              <option value="date">Soonest</option>
              <option value="price">Lowest price</option>
              <option value="availability">Most available</option>
            </select>
          </label>
          <button className="button button-primary" type="submit">Search events</button>
        </form>

        <Feedback>{error}</Feedback>
        {loading ? <Loading label="Loading events…" /> : (
          events.length === 0 ? (
            <div className="empty-state">
              <h3>No events found</h3>
              <p>Try changing your search or check back soon.</p>
            </div>
          ) : (
            <div className="event-grid">
              {events.map((event, index) => (
                <article className={`event-card event-card-${index % 4}`} key={event.id}>
                  <div className="event-card-top">
                    <span className="event-mark" aria-hidden="true">✳</span>
                    <span>{event.city}</span>
                  </div>
                  <p className="event-date">{formatDate(event.startsAt)}</p>
                  <h3><Link to={`/events/${encodeURIComponent(event.id)}`}>{event.title}</Link></h3>
                  <p className="muted">{event.venue}</p>
                  <div className="event-card-bottom">
                    <span>{event.availableSeats > 0 ? `${event.availableSeats} seats left` : 'Sold out'}</span>
                    <strong>{event.cheapestPriceCents === undefined ? 'No tickets' : `From ${formatMoney(event.cheapestPriceCents)}`}</strong>
                  </div>
                </article>
              ))}
            </div>
          )
        )}
      </section>
    </main>
  );
}
