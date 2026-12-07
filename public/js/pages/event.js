import { createBooking, getEvent, pay, releaseExpiredBookings, MOCK_HOLD_DURATION_MS } from '../api.js';
import { el, formatMoney } from '../ui.js';

const container = document.querySelector('#event-content');
const eventId = new URLSearchParams(window.location.search).get('id');
let selectedTier = null;
let activeBooking = null;
let countdownTimer = null;

function setFeedback(message, kind = 'status') {
  const existing = container.querySelector('[data-feedback]');
  if (existing) existing.remove();
  container.prepend(el('p', {
    className: `feedback ${kind}`,
    role: kind === 'error' ? 'alert' : 'status',
    'data-feedback': '',
    textContent: message,
  }));
}

function remainingQuantity(tier) {
  return Math.max(1, Math.min(10, tier.availableSeats));
}

function stopCountdown() {
  if (countdownTimer) window.clearInterval(countdownTimer);
  countdownTimer = null;
}

function startCountdown(booking) {
  stopCountdown();
  const countdown = document.querySelector('#countdown');
  const checkoutButton = document.querySelector('#pay-button');

  const update = () => {
    releaseExpiredBookings();
    const remainingMs = Date.parse(booking.holdExpiresAt) - Date.now();
    if (remainingMs <= 0) {
      stopCountdown();
      countdown.textContent = 'Seat hold expired';
      countdown.className = 'countdown expired';
      checkoutButton.disabled = true;
      setFeedback('Your mock seat hold has expired. Choose a ticket quantity and book again.', 'error');
      return;
    }
    const totalSeconds = Math.ceil(remainingMs / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    countdown.textContent = `Seats held for ${minutes}:${String(seconds).padStart(2, '0')}`;
  };

  update();
  countdownTimer = window.setInterval(update, 1000);
}

async function loadEvent() {
  container.replaceChildren(el('p', { className: 'loading', textContent: 'Loading event…' }));
  if (!eventId) {
    container.replaceChildren(el('h1', { textContent: 'Event not found' }));
    return;
  }

  try {
    const event = await getEvent(eventId);
    renderEvent(event);
  } catch (error) {
    container.replaceChildren(el('h1', { textContent: 'Event not found' }));
  }
}

function renderEvent(event) {
  container.replaceChildren();
  const date = new Intl.DateTimeFormat('en-NG', { dateStyle: 'full', timeStyle: 'short' }).format(new Date(event.startsAt));

  const heading = el('section', { className: 'event-heading' }, [
    el('p', { className: 'eyebrow', textContent: event.city }),
    el('h1', { textContent: event.title }),
    el('p', { className: 'event-location', textContent: `${event.venue} · ${date}` }),
  ]);

  const tierContainer = el('div', { className: 'tier-list' });
  for (const tier of event.tiers) {
    const soldOut = tier.availableSeats === 0;
    const radio = el('input', {
      id: `tier-${tier.id}`,
      type: 'radio',
      name: 'ticket-tier',
      value: tier.id,
      disabled: soldOut,
      'aria-label': `${tier.name}, ${formatMoney(tier.priceCents)}, ${soldOut ? 'sold out' : `${tier.availableSeats} seats remaining`}`,
    });
    if (!soldOut && selectedTier === null) {
      radio.checked = true;
      selectedTier = tier;
    }

    radio.addEventListener('change', () => {
      selectedTier = tier;
      const quantity = document.querySelector('#quantity');
      const max = remainingQuantity(tier);
      quantity.max = String(max);
      quantity.value = String(Math.min(Number(quantity.value) || 1, max));
      updateTotal();
    });

    const tierCard = el('label', { className: `tier-card${soldOut ? ' sold-out' : ''}`, for: `tier-${tier.id}` }, [
      radio,
      el('span', { className: 'tier-details' }, [
        el('strong', { textContent: tier.name }),
        el('span', { className: 'meta', textContent: soldOut ? 'Sold out' : `${tier.availableSeats} seats remaining` }),
      ]),
      el('strong', { className: 'tier-price', textContent: formatMoney(tier.priceCents) }),
    ]);
    tierContainer.append(tierCard);
  }

  const quantity = el('input', {
    id: 'quantity',
    name: 'quantity',
    type: 'number',
    min: '1',
    max: String(selectedTier ? remainingQuantity(selectedTier) : 1),
    value: '1',
  });
  quantity.addEventListener('input', updateTotal);

  const total = el('strong', { id: 'booking-total', textContent: formatMoney(selectedTier ? selectedTier.priceCents : 0) });
  const checkoutButton = el('button', { id: 'checkout-button', className: 'btn', type: 'submit', disabled: selectedTier === null, textContent: 'Proceed to checkout' });

  const bookingForm = el('form', { className: 'booking-form', 'aria-label': 'Ticket quantity' }, [
    el('label', { for: 'quantity' }, [
      el('span', { textContent: 'Quantity' }),
      quantity,
    ]),
    el('p', { className: 'booking-total', textContent: 'Total: ' }, [total]),
    checkoutButton,
  ]);

  bookingForm.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    if (!selectedTier) return;
    const chosenQuantity = Number(quantity.value);
    if (!Number.isInteger(chosenQuantity) || chosenQuantity < 1 || chosenQuantity > remainingQuantity(selectedTier)) {
      setFeedback(`Choose between 1 and ${remainingQuantity(selectedTier)} tickets.`, 'error');
      quantity.value = '1';
      updateTotal();
      return;
    }
    try {
      activeBooking = await createBooking({ tierId: selectedTier.id, quantity: chosenQuantity });
      showCheckout(activeBooking);
      setFeedback(`Seats held for ${chosenQuantity} ticket(s). Complete mock payment before the countdown ends.`);
    } catch (error) {
      setFeedback(error.message || 'Could not create the booking.', 'error');
    }
  });

  container.append(
    heading,
    el('section', { className: 'event-layout' }, [
      el('div', {}, [
        el('h2', { textContent: 'Choose your ticket' }),
        tierContainer,
      ]),
      el('aside', { className: 'checkout-card' }, [
        el('h2', { textContent: 'Booking' }),
        bookingForm,
      ]),
    ]),
  );
  updateTotal();
}

function updateTotal() {
  if (!selectedTier) return;
  const quantity = document.querySelector('#quantity');
  const total = document.querySelector('#booking-total');
  if (quantity && total) {
    total.textContent = formatMoney(selectedTier.priceCents * (Number(quantity.value) || 0));
  }
}

function showBookingConfirmation(booking) {
  const checkoutCard = document.querySelector('.checkout-card');

  const confirmation = el('section', {
    className: 'booking-confirmation',
    'aria-labelledby': 'confirmation-title',
    role: 'status',
  }, [
    el('p', {
      className: 'confirmation-status',
      textContent: 'Payment successful',
    }),
    el('h2', {
      id: 'confirmation-title',
      textContent: "You're booked!",
    }),
    el('p', {
      textContent: 'Your booking is confirmed. No real money was charged.',
    }),
    el('div', { className: 'confirmation-details' }, [
      el('div', { className: 'confirmation-detail' }, [
        el('span', { textContent: 'Booking reference' }),
        el('strong', {
          className: 'booking-reference',
          textContent: booking.reference,
        }),
      ]),
      el('div', { className: 'confirmation-detail' }, [
        el('span', { textContent: 'Tickets' }),
        el('strong', { textContent: String(booking.quantity) }),
      ]),
      el('div', { className: 'confirmation-detail' }, [
        el('span', { textContent: 'Amount paid' }),
        el('strong', { textContent: formatMoney(booking.amountCents) }),
      ]),
    ]),
  ]);

  checkoutCard.replaceChildren(confirmation);
}

function showCheckout(booking) {
  const old = container.querySelector('#checkout-panel');
  if (old) old.remove();

  const paymentSelect = el('select', { id: 'payment-token', name: 'paymentToken' }, [
    el('option', { value: 'mock-success', textContent: 'mock-success (payment succeeds)' }),
    el('option', { value: 'mock-decline', textContent: 'mock-decline (payment is declined)' }),
  ]);
  const checkoutPanel = el('section', { id: 'checkout-panel', className: 'checkout-panel', 'aria-labelledby': 'checkout-title' }, [
    el('h2', { id: 'checkout-title', textContent: 'Mock checkout' }),
    el('p', { id: 'countdown', className: 'countdown', textContent: 'Hold time' }),
    el('p', { className: 'checkout-summary', textContent: `${booking.quantity} ticket(s) · ${formatMoney(booking.amountCents)}` }),
    el('label', { for: 'payment-token' }, [
      el('span', { textContent: 'Mock payment outcome' }),
      paymentSelect,
    ]),
    el('button', { id: 'pay-button', className: 'btn', type: 'button', textContent: 'Pay mock payment' }),
  ]);

  document.querySelector('.checkout-card').append(checkoutPanel);

    document.querySelector('#pay-button').addEventListener('click', async (event) => {
    const payButton = event.currentTarget;
    payButton.disabled = true;

    try {
      const paid = await pay(booking.reference, { paymentToken: paymentSelect.value });
         stopCountdown();
      container.querySelector('[data-feedback]')?.remove();
      showBookingConfirmation(paid);
    } catch (error) {
      payButton.disabled = false;
      setFeedback(error.message || 'Payment could not be completed.', 'error');
    }
  });

  startCountdown(booking);
}

loadEvent();
