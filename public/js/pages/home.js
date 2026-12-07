import { listEvents } from '../api.js';
import { el, formatMoney } from '../ui.js';

const grid = document.querySelector('#event-grid');
const filters = document.querySelector('#filters');
const search = document.querySelector('#search');
const citySelect = document.querySelector('#city');
const maxPrice = document.querySelector('#max-price');
const sort = document.querySelector('#sort');
const statusMessage = document.querySelector('#status-message');
let events = [];
let cityOptionsLoaded = false;

function renderEvents() {
  grid.replaceChildren();
  if (events.length === 0) {
    grid.append(el('p', { className: 'empty-state', textContent: 'No events match these filters.' }));
    return;
  }

  for (const event of events) {
    const cheapest = el('strong', { textContent: event.availableSeats === 0 ? 'Sold out' : `From ${formatMoney(event.cheapestPriceCents)}` });
    const date = el('time', {
      dateTime: event.startsAt,
      textContent: new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.startsAt)),
    });
    const card = el('article', { className: 'event-card' }, [
      el('div', { className: 'event-card-art', 'aria-hidden': 'true', textContent: '🎟️' }),
      el('div', { className: 'event-card-body' }, [
        el('h2', {}, [el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, textContent: event.title })]),
        el('p', { className: 'meta', textContent: `${event.city} · ${event.venue}` }),
        el('p', { className: 'meta' }, [date]),
        el('p', {
  className: 'meta availability',
  textContent: event.availableSeats === 0
    ? 'Sold out · 0 seats left'
    : `${event.availableSeats} seat${event.availableSeats === 1 ? '' : 's'} left across all tiers`,
     }),
        el('div', { className: 'event-card-footer' }, [
          cheapest,
          el('a', {
            className: 'btn',
            href: `/event.html?id=${encodeURIComponent(event.id)}`,
            'aria-label': `View ${event.title}`,
            textContent: event.availableSeats === 0 ? 'Sold out details' : 'View event',
          }),
        ]),
      ]),
    ]);
    grid.append(card);
  }
}

async function loadEvents() {
  statusMessage.textContent = 'Loading events…';
  try {
    const rawMax = maxPrice.value.trim();
const maxPriceNaira = rawMax === '' ? undefined : Number(rawMax);

if (maxPriceNaira !== undefined &&
    (!Number.isFinite(maxPriceNaira) || maxPriceNaira < 0)) {
  statusMessage.textContent = 'Enter a valid maximum price in naira.';
  return;
}

const maxPriceCents = maxPriceNaira === undefined
  ? undefined
  : Math.round(maxPriceNaira * 100);

events = await listEvents({
  q: search.value,
  city: citySelect.value,
  maxPriceCents,
      sortBy: sort.value,
      onlyAvailable: false,
    });

    if (!cityOptionsLoaded) {
      const allEvents = await listEvents({});
      const cities = [...new Set(allEvents.map((event) => event.city))].sort();
      citySelect.replaceChildren(el('option', { value: '', textContent: 'All cities' }));
      for (const city of cities) citySelect.append(el('option', { value: city, textContent: city }));
      cityOptionsLoaded = true;
    }

    statusMessage.textContent = `${events.length} event${events.length === 1 ? '' : 's'} found`;
    renderEvents();
  } catch (error) {
    statusMessage.textContent = error.message || 'Could not load events.';
  }
}

filters.addEventListener('submit', (event) => {
  event.preventDefault();
  loadEvents();
});

for (const control of [search, citySelect, maxPrice, sort]) {
  control.addEventListener(control === search ? 'input' : 'change', () => {
    if (control === search) {
      window.clearTimeout(control.searchTimer);
      control.searchTimer = window.setTimeout(loadEvents, 250);
    } else {
      loadEvents();
    }
  });
}

loadEvents();
