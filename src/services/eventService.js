import {
  addTier as addTierRule,
  createEvent as createEventRule,
  listEventSummaries,
  publishEvent as publishEventRule,
  unpublishEvent as unpublishEventRule,
} from '../domain/inventory.js';
import { searchEvents } from '../domain/eventSearch.js';
import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { loadDomainStore } from './domainStore.js';

function requireOwner(event, userId) {
  if (event && event.organizerId !== userId) {
    throw new DomainError('FORBIDDEN', 'Only the event organizer can change this event');
  }
}

export function createEventService(repository, { clock = systemClock } = {}) {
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

    async assignStaff(eventId, staffUserId, organizerId) {
      const event = await repository.findEventById(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      requireOwner(event, organizerId);
      if (typeof staffUserId !== 'string' || staffUserId.trim() === '') {
        throw new DomainError('VALIDATION', 'staffUserId is required');
      }
      const staffUser = await repository.findUserById(staffUserId);
      if (!staffUser) throw new DomainError('NOT_FOUND', 'Staff user not found');
      if (!['attendee', 'staff'].includes(staffUser.role)) {
        throw new DomainError('VALIDATION', 'Only attendee accounts can be assigned as event staff');
      }
      const assignment = await repository.createStaffAssignment({
        eventId,
        staffUserId,
        assignedBy: organizerId,
        assignedAt: clock.now(),
      });
      if (!assignment) {
        throw new DomainError('INVALID_STATE', 'This account cannot be authorized as event staff');
      }
      return assignment;
    },

    async removeStaff(eventId, staffUserId, organizerId) {
      const event = await repository.findEventById(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      requireOwner(event, organizerId);
      if (typeof staffUserId !== 'string' || staffUserId.trim() === '') {
        throw new DomainError('VALIDATION', 'staffUserId is required');
      }
      const removed = await repository.deleteStaffAssignment(eventId, staffUserId);
      if (!removed) throw new DomainError('NOT_FOUND', 'Staff assignment not found');
      return { eventId, staffUserId, removed: true };
    },

    async listEventStaff(eventId, organizerId) {
      const event = await repository.findEventById(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      requireOwner(event, organizerId);
      return repository.listStaffAssignments(eventId);
    },

    async listAssignedStaffEvents(staffUserId) {
      return repository.listEventsAssignedToStaff(staffUserId);
    },

    async listEvents(criteria = {}) {
      const store = await loadDomainStore(repository);
      const summaries = listEventSummaries(store);
      return searchEvents(summaries, criteria, criteria.sortBy ?? 'date');
    },
  };
}
