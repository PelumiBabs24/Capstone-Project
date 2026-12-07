import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/api.js';
import { useAuth } from '../auth/useAuth.js';
import { Feedback, Loading } from '../components/SiteLayout.jsx';
import { formatDate, formatMoney } from '../lib/format.js';

export default function EventDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, loading: sessionLoading } = useAuth();
  const [event, setEvent] = useState(null);
  const [tierId, setTierId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [booking, setBooking] = useState(null);
  const [paymentToken, setPaymentToken] = useState('mock-success');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [waitlistWorkingTier, setWaitlistWorkingTier] = useState('');

  useEffect(() => {
    let active = true;
    api.getEvent(id)
      .then((result) => {
        if (!active) return;
        setEvent(result);
        setTierId(result.tiers.find((tier) => tier.availableSeats > 0)?.id ?? '');
      })
      .catch((cause) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  const selectedTier = event?.tiers.find((tier) => tier.id === tierId);
  const amountCents = selectedTier ? selectedTier.priceCents * Number(quantity || 0) : 0;

  async function createBooking(submitEvent) {
    submitEvent.preventDefault();
    setError('');
    setSuccess('');
    if (!user) {
      navigate('/login', { state: { from: { pathname: `/events/${encodeURIComponent(id)}` } } });
      return;
    }
    if (user.role !== 'attendee') {
      setError('Only attendee accounts can book tickets.');
      return;
    }
    if (!selectedTier || !Number.isInteger(Number(quantity)) || Number(quantity) < 1 ||
        Number(quantity) > 10 || Number(quantity) > selectedTier.availableSeats) {
      setError('Choose an available ticket tier and a quantity from 1 to 10 within the remaining seats.');
      return;
    }

    setWorking(true);
    try {
      const created = await api.createBooking({ tierId, quantity: Number(quantity) });
      setBooking(created);
      setSuccess('Your seats are reserved. Complete mock payment to confirm your tickets.');
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorking(false);
    }
  }

  async function payForBooking() {
    if (!booking) return;
    setWorking(true);
    setError('');
    setSuccess('');
    try {
      const paid = await api.pay(booking.reference, paymentToken);
      setBooking(paid);
      setSuccess('Payment successful. Your booking is confirmed.');
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorking(false);
    }
  }

  async function joinWaitlist(tier) {
    if (!user) {
      navigate('/login', { state: { from: { pathname: `/events/${encodeURIComponent(id)}` } } });
      return;
    }
    if (user.role !== 'attendee') {
      setError('Only attendee accounts can join a waitlist.');
      return;
    }

    setError('');
    setSuccess('');
    setWaitlistWorkingTier(tier.id);
    try {
      const entry = await api.joinWaitlist(tier.id, Number(quantity) || 1);
      setSuccess(`You joined the ${tier.name} waitlist at position ${entry.position}.`);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWaitlistWorkingTier('');
    }
  }

  if (loading || sessionLoading) return <main className="content-section"><Loading label="Loading event…" /></main>;
  if (error && !event) {
    return <main className="content-section"><Feedback>{error}</Feedback><Link to="/">Back to events</Link></main>;
  }
  if (!event) return <main className="content-section"><p>Event not found.</p><Link to="/">Back to events</Link></main>;

  return (
    <main className="content-section">
      <Link className="text-link" to="/">← All events</Link>
      <section className="event-detail-heading">
        <p className="eyebrow">{event.city} · {event.venue}</p>
        <h1>{event.title}</h1>
        <p>{formatDate(event.startsAt)}</p>
      </section>
      <div className="detail-layout">
        <section>
          <div className="section-heading">
            <div><p className="eyebrow">Choose your place</p><h2>Ticket options</h2></div>
          </div>
          <div className="tier-list">
            {event.tiers.map((tier) => (
              <div className="tier-choice" key={tier.id}>
                <label className={`tier-option${tier.availableSeats === 0 ? ' tier-sold-out' : ''}`}>
                  <input
                    checked={tierId === tier.id}
                    disabled={tier.availableSeats === 0}
                    name="tier"
                    onChange={() => { setTierId(tier.id); setBooking(null); }}
                    type="radio"
                    value={tier.id}
                  />
                  <span><strong>{tier.name}</strong><small>{tier.availableSeats} seats available</small></span>
                  <strong>{formatMoney(tier.priceCents)}</strong>
                </label>
                {tier.availableSeats === 0 && (
                  <button
                    className="button button-outline"
                    disabled={waitlistWorkingTier === tier.id || working}
                    onClick={() => joinWaitlist(tier)}
                    type="button"
                  >
                    {waitlistWorkingTier === tier.id ? 'Joining…' : 'Join waitlist'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
        <aside className="checkout-card">
          <p className="eyebrow">Your booking</p>
          <h2>{selectedTier?.name ?? 'Choose a ticket'}</h2>
          {booking ? (
            <div className="booking-summary">
              <p>{booking.quantity} ticket(s) · {formatMoney(booking.amountCents)}</p>
              <p>Reference: <strong>{booking.reference}</strong></p>
              {booking.status === 'pending' ? (
                <>
                  <label>
                    Mock payment result
                    <select onChange={(eventValue) => setPaymentToken(eventValue.target.value)} value={paymentToken}>
                      <option value="mock-success">Successful payment</option>
                      <option value="mock-decline">Declined payment</option>
                    </select>
                  </label>
                  <button className="button button-primary button-full" disabled={working} onClick={payForBooking} type="button">
                    {working ? 'Processing…' : 'Pay securely (mock)'}
                  </button>
                </>
              ) : <p className="status-pill">Paid</p>}
            </div>
          ) : (
            <form onSubmit={createBooking}>
              <label>
                Number of tickets
                <input
                  max={Math.min(10, selectedTier?.availableSeats ?? 1)}
                  min="1"
                  onChange={(eventValue) => setQuantity(eventValue.target.value)}
                  type="number"
                  value={quantity}
                />
              </label>
              <p className="total-row"><span>Total</span><strong>{formatMoney(amountCents)}</strong></p>
              <button className="button button-primary button-full" disabled={working || !selectedTier} type="submit">
                {working ? 'Reserving…' : 'Reserve tickets'}
              </button>
              {!user && <p className="muted small">You’ll be asked to sign in as an attendee.</p>}
            </form>
          )}
          <Feedback>{error}</Feedback>
          <Feedback kind="success">{success}</Feedback>
        </aside>
      </div>
    </main>
  );
}
