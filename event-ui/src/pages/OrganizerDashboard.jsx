import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/api.js';
import { Feedback, Loading } from '../components/SiteLayout.jsx';
import { formatDate, formatMoney } from '../lib/format.js';

const EMPTY_EVENT = { title: '', city: '', venue: '', startsAt: '' };
const EMPTY_TIER = { name: '', price: '', capacity: '' };

export default function OrganizerDashboard() {
  const [events, setEvents] = useState([]);
  const [eventForm, setEventForm] = useState(EMPTY_EVENT);
  const [tierForms, setTierForms] = useState({});
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadEvents = useCallback(async () => {
    try {
      setEvents(await api.listMyEvents());
    } catch (cause) {
      setError(cause.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.listMyEvents()
      .then((result) => { if (active) setEvents(result); })
      .catch((cause) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function createEvent(event) {
    event.preventDefault();
    setWorking('create-event');
    setError('');
    setSuccess('');
    try {
      await api.createEvent({
        ...eventForm,
        startsAt: new Date(eventForm.startsAt).toISOString(),
      });
      setEventForm(EMPTY_EVENT);
      setSuccess('Draft event created. Add a ticket tier to publish it.');
      await loadEvents();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorking('');
    }
  }

  function updateTierForm(eventId, key, value) {
    setTierForms((current) => ({
      ...current,
      [eventId]: { ...EMPTY_TIER, ...current[eventId], [key]: value },
    }));
  }

  async function addTier(event, submitEvent) {
    submitEvent.preventDefault();
    const form = tierForms[event.id] ?? EMPTY_TIER;
    const price = Number(form.price);
    const capacity = Number(form.capacity);
    if (!form.name.trim() || !Number.isFinite(price) || price < 0 ||
        !Number.isInteger(capacity) || capacity < 1) {
      setError('Enter a tier name, a non-negative price and a whole-number capacity above zero.');
      return;
    }
    setWorking(`tier-${event.id}`);
    setError('');
    setSuccess('');
    try {
      await api.addTier(event.id, {
        name: form.name.trim(),
        priceCents: Math.round(price * 100),
        capacity,
      });
      setTierForms((current) => ({ ...current, [event.id]: EMPTY_TIER }));
      setSuccess(`Ticket tier added to ${event.title}.`);
      await loadEvents();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorking('');
    }
  }

  async function changeStatus(event) {
    setWorking(`status-${event.id}`);
    setError('');
    setSuccess('');
    try {
      if (event.status === 'published') await api.unpublishEvent(event.id);
      else await api.publishEvent(event.id);
      setSuccess(`${event.title} is now ${event.status === 'published' ? 'a draft' : 'published'}.`);
      await loadEvents();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorking('');
    }
  }

  return (
    <main className="content-section">
      <div className="section-heading">
        <div><p className="eyebrow">Your events</p><h1>Organizer dashboard</h1></div>
      </div>
      <Feedback>{error}</Feedback>
      <Feedback kind="success">{success}</Feedback>

      <section className="form-panel" aria-labelledby="create-event-heading">
        <div className="section-heading">
          <div><p className="eyebrow">Start something</p><h2 id="create-event-heading">Create an event</h2></div>
        </div>
        <form className="form-grid" onSubmit={createEvent}>
          <label>
            Event title
            <input onChange={(event) => setEventForm({ ...eventForm, title: event.target.value })} required value={eventForm.title} />
          </label>
          <label>
            City
            <input onChange={(event) => setEventForm({ ...eventForm, city: event.target.value })} required value={eventForm.city} />
          </label>
          <label>
            Venue
            <input onChange={(event) => setEventForm({ ...eventForm, venue: event.target.value })} value={eventForm.venue} />
          </label>
          <label>
            Start date and time
            <input onChange={(event) => setEventForm({ ...eventForm, startsAt: event.target.value })} required type="datetime-local" value={eventForm.startsAt} />
          </label>
          <button className="button button-primary" disabled={working === 'create-event'} type="submit">
            {working === 'create-event' ? 'Creating…' : 'Create draft'}
          </button>
        </form>
      </section>

      <section className="owned-events" aria-labelledby="managed-events-heading">
        <div className="section-heading">
          <div><p className="eyebrow">Manage and publish</p><h2 id="managed-events-heading">Your event listings</h2></div>
          <button className="button button-outline" disabled={loading} onClick={() => { setLoading(true); loadEvents(); }} type="button">Refresh</button>
        </div>
        {loading ? <Loading label="Loading your events…" /> : events.length === 0 ? (
          <div className="empty-state"><h3>No events yet</h3><p>Create a draft above to get started.</p></div>
        ) : (
          <div className="organizer-event-list">
            {events.map((event) => {
              const tierForm = tierForms[event.id] ?? EMPTY_TIER;
              const statusWorking = working === `status-${event.id}`;
              return (
                <article className="organizer-event-card" key={event.id}>
                  <div className="organizer-event-heading">
                    <div>
                      <p className="eyebrow">{event.city} · {formatDate(event.startsAt)}</p>
                      <h3>{event.title}</h3>
                      <p className="muted">{event.venue}</p>
                    </div>
                    <span className={`status-pill status-${event.status}`}>{event.status}</span>
                  </div>
                  <div className="tier-summary-list">
                    {event.tiers.map((tier) => (
                      <div className="tier-summary" key={tier.id}>
                        <span><strong>{tier.name}</strong><small>{tier.availableSeats} of {tier.capacity} seats available</small></span>
                        <strong>{formatMoney(tier.priceCents)}</strong>
                      </div>
                    ))}
                    {event.tiers.length === 0 && <p className="muted">Add at least one ticket tier before publishing.</p>}
                  </div>
                  <form className="tier-form" onSubmit={(submitEvent) => addTier(event, submitEvent)}>
                    <label>
                      Tier name
                      <input onChange={(inputEvent) => updateTierForm(event.id, 'name', inputEvent.target.value)} required value={tierForm.name} />
                    </label>
                    <label>
                      Price (₦)
                      <input min="0" onChange={(inputEvent) => updateTierForm(event.id, 'price', inputEvent.target.value)} required step="0.01" type="number" value={tierForm.price} />
                    </label>
                    <label>
                      Capacity
                      <input min="1" onChange={(inputEvent) => updateTierForm(event.id, 'capacity', inputEvent.target.value)} required step="1" type="number" value={tierForm.capacity} />
                    </label>
                    <button className="button button-outline" disabled={working === `tier-${event.id}`} type="submit">
                      {working === `tier-${event.id}` ? 'Adding…' : 'Add tier'}
                    </button>
                  </form>
                  <div className="event-actions">
                    <button
                      className="button button-primary"
                      disabled={statusWorking || (event.status === 'draft' && event.tiers.length === 0)}
                      onClick={() => changeStatus(event)}
                      type="button"
                    >
                      {statusWorking ? 'Saving…' : event.status === 'published' ? 'Unpublish event' : 'Publish event'}
                    </button>
                    {event.status === 'draft' && event.tiers.length === 0 && <small className="muted">Add a ticket tier to enable publishing.</small>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
