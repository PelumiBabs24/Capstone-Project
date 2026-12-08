import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api } from '../api/api.js';
import { useAuth } from '../auth/useAuth.js';
import { Feedback, Loading } from '../components/SiteLayout.jsx';
import { formatDate, formatMoney } from '../lib/format.js';
import { generateTicketQr, ticketDisplayReducer } from '../lib/ticketQr.js';

function fetchTicketData() {
  return Promise.all([
    api.listMyBookings(),
    api.listMyWaitlistOffers(),
  ]);
}

export default function MyTickets() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [workingReference, setWorkingReference] = useState('');
  const [workingOfferId, setWorkingOfferId] = useState('');
  const [offerNow, setOfferNow] = useState(null);
  const [refundPreview, setRefundPreview] = useState(null);
  const [error, setError] = useState('');
  const [ticketDisplay, dispatchTicketDisplay] = useReducer(ticketDisplayReducer, {});
  const [ticketWorkingReference, setTicketWorkingReference] = useState('');
  const [ticketError, setTicketError] = useState('');
  const [ticketErrorReference, setTicketErrorReference] = useState('');
  const paidReferences = useRef(new Set());
  const ticketRequestId = useRef(0);
  const componentActive = useRef(false);

  const loadData = useCallback(async () => {
    try {
      const [nextBookings, nextOffers] = await fetchTicketData();
      paidReferences.current = new Set(
        nextBookings.filter((booking) => booking.status === 'paid').map((booking) => booking.reference),
      );
      setBookings(nextBookings);
      const eligibleReferences = new Set(
        nextBookings.filter((booking) => booking.status === 'paid').map((booking) => booking.reference),
      );
      dispatchTicketDisplay({ type: 'retain-paid', references: eligibleReferences });
      setOffers(nextOffers);
      setOfferNow(Date.now());
    } catch (cause) {
      setError(cause.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchTicketData()
      .then(([nextBookings, nextOffers]) => {
        if (active) {
          paidReferences.current = new Set(
            nextBookings.filter((booking) => booking.status === 'paid').map((booking) => booking.reference),
          );
          setBookings(nextBookings);
          const eligibleReferences = new Set(
            nextBookings.filter((booking) => booking.status === 'paid').map((booking) => booking.reference),
          );
          dispatchTicketDisplay({ type: 'retain-paid', references: eligibleReferences });
          setOffers(nextOffers);
          setOfferNow(Date.now());
        }
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    componentActive.current = true;
    return () => {
      componentActive.current = false;
      ticketRequestId.current += 1;
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setOfferNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function previewCancellation(reference) {
    setError('');
    setRefundPreview(null);
    try {
      const preview = await api.previewRefund(reference);
      setRefundPreview({ reference, amountCents: preview.refundAmountCents });
    } catch (cause) {
      setError(cause.message);
    }
  }

  async function cancel(reference) {
    setWorkingReference(reference);
    setError('');
    try {
      await api.cancelBooking(reference);
      setRefundPreview(null);
      await loadData();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorkingReference('');
    }
  }

  async function acceptOffer(offerId) {
    setWorkingOfferId(offerId);
    setError('');
    try {
      await api.acceptWaitlistOffer(offerId);
      await loadData();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorkingOfferId('');
    }
  }

  async function showTicket(reference) {
    const booking = bookings.find((item) => item.reference === reference);
    if (!booking || booking.status !== 'paid' || ticketWorkingReference) return;
    const ownerId = user?.id;
    const requestId = ++ticketRequestId.current;
    setTicketWorkingReference(reference);
    setTicketError('');
    setTicketErrorReference('');

    const requestIsCurrent = () => (
      componentActive.current &&
      ticketRequestId.current === requestId &&
      ownerId &&
      user?.id === ownerId &&
      paidReferences.current.has(reference)
    );

    try {
      let ticket = ticketDisplay[reference];
      if (!ticket) {
        const result = await api.getTicketToken(reference);
        if (!requestIsCurrent()) return;
        ticket = { token: result.ticketToken, qrImage: '' };
        dispatchTicketDisplay({ type: 'store', reference, token: ticket.token });
      } else {
        dispatchTicketDisplay({ type: 'show', reference });
      }
      if (!ticket.qrImage) {
        try {
          const qrImage = await generateTicketQr(booking, ticket.token);
          if (!requestIsCurrent()) return;
          ticket = { ...ticket, qrImage };
          dispatchTicketDisplay({ type: 'qr-ready', reference, qrImage });
        } catch {
          if (requestIsCurrent()) {
            setTicketError('QR generation failed. You can still use the signed ticket code below for manual check-in.');
            setTicketErrorReference(reference);
          }
        }
      }
    } catch (cause) {
      if (requestIsCurrent()) {
        setTicketError(cause.message || 'Could not load this ticket. Please try again.');
        setTicketErrorReference(reference);
      }
    } finally {
      if (componentActive.current && ticketRequestId.current === requestId) {
        setTicketWorkingReference('');
      }
    }
  }

  function hideTicket(reference) {
    dispatchTicketDisplay({ type: 'hide', reference });
    setTicketErrorReference((current) => (current === reference ? '' : current));
  }

  return (
    <main className="content-section">
      <div className="section-heading">
        <div><p className="eyebrow">Your plans</p><h1>My tickets</h1></div>
        <span className="muted">{bookings.length} {bookings.length === 1 ? 'booking' : 'bookings'}</span>
      </div>
      <Feedback>{error}</Feedback>
      {offers.length > 0 && (
        <section className="active-offers" aria-labelledby="offers-title">
          <div className="section-heading">
            <div><p className="eyebrow">A seat opened up</p><h2 id="offers-title">Your waitlist offers</h2></div>
          </div>
          <div className="ticket-list">
            {offers.map((offer) => {
              const remainingSeconds = offerNow === null
                ? null
                : Math.max(0, Math.ceil((offer.expiresAt - offerNow) / 1000));
              const minutes = Math.floor(remainingSeconds / 60);
              const seconds = String(remainingSeconds % 60).padStart(2, '0');
              return (
                <article className="ticket-card" key={offer.id}>
                  <div className="ticket-main">
                    <p className="eyebrow">{offer.eventTitle} · {offer.tierName}</p>
                    <h2>{offer.quantity} seat(s) are reserved for you</h2>
                    <p
                      className="muted"
                      role="timer"
                      aria-label={remainingSeconds === null
                        ? 'Checking offer time'
                        : `${minutes} minutes and ${seconds} seconds remaining`}
                    >
                      {remainingSeconds === null ? 'Checking offer time…' : `Offer expires in ${minutes}:${seconds}`}
                    </p>
                  </div>
                  <div className="ticket-side">
                    <button
                      className="button button-primary"
                      disabled={remainingSeconds === null || remainingSeconds === 0 || workingOfferId === offer.id}
                      onClick={() => acceptOffer(offer.id)}
                      type="button"
                    >
                      {workingOfferId === offer.id ? 'Accepting…' : 'Accept offer'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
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
                {booking.status === 'paid' && (
                  refundPreview?.reference === booking.reference ? (
                    <div className="refund-confirmation">
                      <p>Refund amount: <strong>{formatMoney(refundPreview.amountCents)}</strong></p>
                      <button
                        className="button button-outline"
                        disabled={workingReference === booking.reference}
                        onClick={() => cancel(booking.reference)}
                        type="button"
                      >
                        {workingReference === booking.reference ? 'Cancelling…' : 'Confirm cancellation'}
                      </button>
                    </div>
                  ) : (
                    <button
                      className="button button-outline"
                      onClick={() => previewCancellation(booking.reference)}
                      type="button"
                    >
                      Preview refund & cancel
                    </button>
                  )
                )}
                {booking.status === 'paid' && (
                  ticketDisplay[booking.reference]?.visible ? (
                    <button
                      className="button button-outline"
                      onClick={() => hideTicket(booking.reference)}
                      type="button"
                    >
                      Hide ticket
                    </button>
                  ) : (
                    <button
                      className="button button-primary"
                      disabled={ticketWorkingReference !== ''}
                      onClick={() => showTicket(booking.reference)}
                      type="button"
                    >
                      {ticketWorkingReference === booking.reference
                        ? 'Loading ticket…'
                        : ticketDisplay[booking.reference] ? 'Show ticket' : 'Load ticket'}
                    </button>
                  )
                )}
              </div>
              {booking.status === 'paid' && ticketDisplay[booking.reference]?.visible && (
                <section className="ticket-token-panel" aria-label={`Ticket code for ${booking.event?.title ?? 'event'}`}>
                  <h3>Ticket code</h3>
                  <p className="muted">
                    Present this QR code to staff, or use the signed code below for manual check-in.
                  </p>
                  {ticketDisplay[booking.reference].qrImage && (
                    <img
                      className="ticket-qr-image"
                      src={ticketDisplay[booking.reference].qrImage}
                      alt={`QR code for ticket to ${booking.event?.title ?? 'event'}`}
                      width="288"
                      height="288"
                      decoding="async"
                    />
                  )}
                  <code className="ticket-token-value">{ticketDisplay[booking.reference].token}</code>
                </section>
              )}
              {booking.status === 'paid' && ticketWorkingReference === booking.reference && (
                <p className="ticket-token-message" role="status">Retrieving your ticket code…</p>
              )}
              {booking.status === 'paid' && ticketErrorReference === booking.reference && ticketError && ticketWorkingReference === '' && (
                <p className="ticket-token-message" role="alert">{ticketError}</p>
              )}
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
