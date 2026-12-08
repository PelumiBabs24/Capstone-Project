import { clearSession, getToken } from './session.js';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.');
  }

  let payload = null;
  if (response.headers.get('content-type')?.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      throw new ApiError('INVALID_RESPONSE', 'The server returned an invalid response.', response.status);
    }
  }
  if (!response.ok) {
    const error = payload?.error;
    if (response.status === 401 && token) {
      clearSession();
      globalThis.dispatchEvent?.(new Event('ticketly:session-expired'));
    }
    throw new ApiError(
      typeof error?.code === 'string' ? error.code : 'REQUEST_FAILED',
      typeof error?.message === 'string' ? error.message : `Request failed (${response.status}).`,
      response.status,
    );
  }
  return payload;
}

function queryString(criteria = {}) {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && value !== '') {
      parameters.set(key === 'sortBy' ? 'sort' : key, String(value));
    }
  }
  const query = parameters.toString();
  return query ? `?${query}` : '';
}

export const api = {
  signup: (credentials) => request('/api/auth/signup', { method: 'POST', body: credentials }),
  login: (credentials) => request('/api/auth/login', { method: 'POST', body: credentials }),
  me: () => request('/api/auth/me'),
  listEvents: (criteria) => request(`/api/events${queryString(criteria)}`),
  getEvent: (id) => request(`/api/events/${encodeURIComponent(id)}`),
  createBooking: (booking) => request('/api/bookings', { method: 'POST', body: booking }),
  pay: (reference, paymentToken) => request(
    `/api/bookings/${encodeURIComponent(reference)}/pay`,
    { method: 'POST', body: { paymentToken } },
  ),
  listMyBookings: async () => (await request('/api/bookings')).bookings,
  getTicketToken: (reference) => request(
    `/api/bookings/${encodeURIComponent(reference)}/ticket`,
  ),
  cancelBooking: (reference) => request(
    `/api/bookings/${encodeURIComponent(reference)}/cancel`,
    { method: 'POST' },
  ),
  previewRefund: (reference) => request(
    `/api/bookings/${encodeURIComponent(reference)}/refund-preview`,
  ),
  joinWaitlist: (tierId, quantity) => request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity },
  }),
  listMyWaitlistOffers: async () => (await request('/api/waitlist/offers')).offers,
  acceptWaitlistOffer: (offerId) => request(
    `/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`,
    { method: 'POST' },
  ),
  listMyEvents: async () => (await request('/api/my/events')).events,
  createEvent: (event) => request('/api/events', { method: 'POST', body: event }),
  addTier: (eventId, tier) => request(
    `/api/events/${encodeURIComponent(eventId)}/tiers`,
    { method: 'POST', body: tier },
  ),
  publishEvent: (eventId) => request(
    `/api/events/${encodeURIComponent(eventId)}/publish`,
    { method: 'POST' },
  ),
  unpublishEvent: (eventId) => request(
    `/api/events/${encodeURIComponent(eventId)}/unpublish`,
    { method: 'POST' },
  ),
};
