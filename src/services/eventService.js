import {
  addTier as addTierRule,
  createEvent as createEventRule,
  listEventSummaries,
  publishEvent as publishEventRule,
  unpublishEvent as unpublishEventRule,
} from '../domain/inventory.js';
import { searchEvents } from '../domain/eventSearch.js';
import { DomainError } from '../domain/errors.js';
import { loadDomainStore } from './domainStore.js';

function requireOwner(event, userId) {
  if (event && event.organizerId !== userId) {
    throw new DomainError('FORBIDDEN', 'Only the event organizer can change this event');
  }
}

export function createEventService(repository) {
  return {
    async createEvent(input, organizerId) {
      const store = await loadDomainStore(repository);
      const event = createEventRule(store, { ...input, organizerId });
      return repository.createEvent(event);
    },

    async addTier(eventId, input, organizerId) {
      const store = await loadDomainStore(repository);
      const event = store.events.get(eventId);
      requireOwner(event, organizerId);
      const tier = addTierRule(store, eventId, input);
      await repository.saveEvent(event);
      return repository.createTier(tier);
    },

    async publishEvent(eventId, organizerId) {
      const store = await loadDomainStore(repository);
      const event = store.events.get(eventId);
      requireOwner(event, organizerId);
      const published = publishEventRule(store, eventId);
      return repository.saveEvent(published);
    },

    async unpublishEvent(eventId, organizerId) {
      const store = await loadDomainStore(repository);
      const event = store.events.get(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      requireOwner(event, organizerId);
      if (event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'Only a published event can be unpublished');
      }
      const unpublished = unpublishEventRule(store, eventId);
      return repository.saveEvent(unpublished);
    },

    async viewEvent(eventId, userId) {
      const store = await loadDomainStore(repository);
      const event = store.events.get(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      if (event.status !== 'published' && event.organizerId !== userId) {
        throw new DomainError('NOT_FOUND', 'Event not found');
      }
      return listEventSummaries(store, { publishedOnly: false }).find(
        (summary) => summary.id === eventId,
      );
    },

    async listOrganizerEvents(organizerId) {
      const store = await loadDomainStore(repository);
      return listEventSummaries(store, { publishedOnly: false })
        .filter((event) => event.organizerId === organizerId);
    },

    async listEvents(criteria = {}) {
      const store = await loadDomainStore(repository);
      const summaries = listEventSummaries(store);
      return searchEvents(summaries, criteria, criteria.sortBy ?? 'date');
    },
  };
}