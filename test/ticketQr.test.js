import assert from 'node:assert/strict';
import test from 'node:test';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
import { generateTicketQr, ticketDisplayReducer } from '../event-ui/src/lib/ticketQr.js';

const secret = 'ticket-qr-test-secret-that-is-at-least-32-bytes';
const ticketToken = signTicketToken({
  bookingReference: 'BKG-QR-TEST',
  issuedAt: 1_800_000_000_000,
}, { secret });

test('generates a QR image from a valid signed token using QRCode', async () => {
  const image = await generateTicketQr({ status: 'paid' }, ticketToken);
  assert.match(image, /^data:image\/png;base64,/);
  assert.deepEqual(verifyTicketToken(ticketToken, { secret }), {
    bookingReference: 'BKG-QR-TEST',
    issuedAt: 1_800_000_000_000,
  });
});

test('encodes the exact signed ticket token with scan-friendly QR settings', async () => {
  let encodedValue;
  let options;
  const encoder = {
    async toDataURL(value, suppliedOptions) {
      encodedValue = value;
      options = suppliedOptions;
      return 'data:image/png;base64,test';
    },
  };

  const result = await generateTicketQr({ status: 'paid' }, ticketToken, encoder);
  assert.equal(result, 'data:image/png;base64,test');
  assert.equal(encodedValue, ticketToken);
  assert.deepEqual(options, {
    errorCorrectionLevel: 'M',
    margin: 4,
    width: 288,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
});

test('does not generate QR codes for unpaid or otherwise ineligible bookings', async () => {
  let calls = 0;
  const encoder = { toDataURL: async () => { calls += 1; return 'unused'; } };
  for (const status of ['pending', 'cancelled', 'refunded', 'checked_in']) {
    assert.equal(await generateTicketQr({ status }, ticketToken, encoder), null);
  }
  assert.equal(calls, 0);
});

test('reports QR generation failures without changing the signed-token fallback', async () => {
  const encoder = { toDataURL: async () => { throw new Error('encoder failed'); } };
  await assert.rejects(generateTicketQr({ status: 'paid' }, ticketToken, encoder), /encoder failed/);
  assert.deepEqual(verifyTicketToken(ticketToken, { secret }).bookingReference, 'BKG-QR-TEST');
});

test('requires the backend-signed ticket token before generating QR data', async () => {
  await assert.rejects(
    generateTicketQr({ status: 'paid' }, ''),
    /signed ticket token is required/,
  );
});

test('hiding and revealing a ticket retains its QR and token in component state', () => {
  const shown = ticketDisplayReducer({}, {
    type: 'store',
    reference: 'BKG-QR-TEST',
    token: ticketToken,
    qrImage: 'data:image/png;base64,qr',
  });
  const hidden = ticketDisplayReducer(shown, { type: 'hide', reference: 'BKG-QR-TEST' });
  assert.equal(hidden['BKG-QR-TEST'].visible, false);
  assert.equal(hidden['BKG-QR-TEST'].token, ticketToken);
  assert.equal(hidden['BKG-QR-TEST'].qrImage, 'data:image/png;base64,qr');

  const revealed = ticketDisplayReducer(hidden, { type: 'show', reference: 'BKG-QR-TEST' });
  assert.equal(revealed['BKG-QR-TEST'].visible, true);
  assert.equal(revealed['BKG-QR-TEST'].token, ticketToken);
  assert.equal(revealed['BKG-QR-TEST'].qrImage, 'data:image/png;base64,qr');
});

test('removes token and QR state when a booking is no longer paid', () => {
  const state = {
    'BKG-QR-TEST': { token: ticketToken, qrImage: 'data:image/png;base64,qr', visible: true },
    'BKG-OTHER': { token: 'other', qrImage: 'other-image', visible: true },
  };
  const next = ticketDisplayReducer(state, {
    type: 'retain-paid',
    references: new Set(['BKG-OTHER']),
  });
  assert.equal(next['BKG-QR-TEST'], undefined);
  assert.equal(next['BKG-OTHER'].token, 'other');
});
