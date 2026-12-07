import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/api.js';
import { Feedback, Loading } from '../components/SiteLayout.jsx';
import { formatDate, formatMoney } from '../lib/format.js';

export default function MyTickets() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [workingReference, setWorkingReference] = useState('');
  const [error, setError] = useState('');

  const loadBookings = useCallback(async () => {
    try {
      setBookings(await api.listMyBookings());
    } catch (cause) {
      setError(cause.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.listMyBookings()
      .then((result) => { if (active) setBookings(result); })
      .catch((cause) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function cancel(reference) {
    setWorkingReference(reference);
    setError('');
    try {
      await api.cancelBooking(reference);
      await loadBookings();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorkingReference('');
    }
  }

  return (
    <main className="content-section">
      <div className="section-heading">
        <div><p className="eyebrow">Your plans</p><h1>My tickets</h1></div>
        <span className="muted">{bookings.length} {bookings.length === 1 ? 'booking' : 'bookings'}</span>
      </div>
      <Feedback>{error}</Feedback>
      {loading ? <Loading label="Loading your tickets…" /> : bookings.length === 0 ? (
        <div className="empty-state">
          <span className="empty-mark" aria-hidden="true">✳</span>
          <h2>No tickets yet</h2>
          <p>Once you book an event, your tickets and references will live here.</p>
        </div>
      ) : (
        <div className="ticket-list">
          {bookings.map((booking) => (
            <article className="ticket-card" key={booking.reference}>
              <div className="ticket-main">
                <p className="eyebrow">{booking.event?.city} · {booking.ticketTier?.name}</p>
                <h2>{booking.event?.title ?? 'Event'}</h2>
                <p className="muted">{booking.event ? `${booking.event.venue} · ${formatDate(booking.event.startsAt)}` : ''}</p>
                <dl className="ticket-details">
                  <div><dt>Reference</dt><dd>{booking.reference}</dd></div>
                  <div><dt>Quantity</dt><dd>{booking.quantity}</dd></div>
                  <div><dt>Amount</dt><dd>{formatMoney(booking.amountCents)}</dd></div>
                </dl>
              </div>
              <div className="ticket-side">
                <span className={`status-pill status-${booking.status}`}>{booking.status}</span>
                {booking.status === 'pending' && (
                  <button
                    className="button button-outline"
                    disabled={workingReference === booking.reference}
                    onClick={() => cancel(booking.reference)}
                    type="button"
                  >
                    {workingReference === booking.reference ? 'Cancelling…' : 'Cancel booking'}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
