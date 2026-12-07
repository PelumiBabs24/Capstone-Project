import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOCK_HOLD_DURATION_MS,
  MOCK_PAYMENT_DECLINE_TOKEN,
  MOCK_PAYMENT_SUCCESS_TOKEN,
  createBooking,
  getEvent,
  listEvents,
  pay,
  releaseExpiredBookings,
} from '../public/js/api.js';

test('mock event filtering and sorting match the public summary shape', async () => {
  const lagos = await listEvents({ city: 'Lagos', maxPriceCents: 500000, sortBy: 'price' });
  assert.equal(lagos.length, 1);
  assert.equal(lagos[0].title, 'Lagos Tech Meetup');
  assert.equal(lagos[0].tiers[0].priceCents, 500000);
  assert.equal(lagos[0].cheapestPriceCents, 500000);

  const searched = await listEvents({ q: 'amphitheatre', sortBy: 'date' });
  assert.equal(searched.length, 1);
  assert.equal(searched[0].city, 'Port Harcourt');

  const priced = await listEvents({ sortBy: 'price' });
  assert.equal(priced[0].cheapestPriceCents, 120000);
});

test('mock event detail includes ticket tiers and sold-out tiers', async () => {
  const lagos = await getEvent('lagos-tech-meetup');
  assert.equal(lagos.tiers.length, 2);
  assert.equal(lagos.tiers[0].availableSeats, 50);
  assert.equal(lagos.tiers[1].availableSeats, 0);
  await assert.rejects(getEvent('missing-event'), (error) => error.code === 'NOT_FOUND');
});

test('mock booking validates quantity and sold-out tiers', async () => {
  await assert.rejects(
    createBooking({ tierId: 'lagos-general', quantity: 11 }),
    (error) => error.code === 'VALIDATION',
  );
  await assert.rejects(
    createBooking({ tierId: 'lagos-vip', quantity: 1 }),
    (error) => error.code === 'SOLD_OUT',
  );
});

test('successful mock payment marks a booking paid and consumes held seats', async () => {
  const booking = await createBooking({ tierId: 'lagos-general', quantity: 2 });
  assert.equal(booking.status, 'pending');
  assert.equal(booking.amountCents, 1000000);
  assert.equal(typeof booking.holdExpiresAt, 'string');
  assert.ok(Date.parse(booking.holdExpiresAt) - Date.now() <= MOCK_HOLD_DURATION_MS);

  const paid = await pay(booking.reference, { paymentToken: MOCK_PAYMENT_SUCCESS_TOKEN });
  assert.equal(paid.status, 'paid');
  const lagos = await getEvent('lagos-tech-meetup');
  assert.equal(lagos.tiers[0].sold, 2);
  assert.equal(lagos.tiers[0].reserved, 0);
});

test('declined mock payment stays pending and can be retried successfully', async () => {
  const booking = await createBooking({ tierId: 'abuja-standard', quantity: 1 });
  await assert.rejects(
    pay(booking.reference, { paymentToken: MOCK_PAYMENT_DECLINE_TOKEN }),
    (error) => error.code === 'PAYMENT_DECLINED',
  );
  const retried = await pay(booking.reference, { paymentToken: MOCK_PAYMENT_SUCCESS_TOKEN });
  assert.equal(retried.status, 'paid');
});

test('expired mock holds are released once', async () => {
  const booking = await createBooking({ tierId: 'ibadan-day', quantity: 3 });
  const before = await getEvent('ibadan-creatives-festival');
  assert.equal(before.tiers[0].availableSeats, 57);

  const expiry = Date.parse(booking.holdExpiresAt) + 1;
  assert.equal(releaseExpiredBookings(expiry), 1);
  assert.equal(releaseExpiredBookings(expiry), 0);
  await assert.rejects(
    pay(booking.reference, { paymentToken: MOCK_PAYMENT_SUCCESS_TOKEN }),
    (error) => error.code === 'INVALID_TRANSITION',
  );
});
