import { DomainError } from '../domain/errors.js';
import { USER_ROLES, verifyToken } from '../lib/token.js';

export function requireUser(request) {
  const authorization = request?.headers?.authorization;
  if (typeof authorization !== 'string') {
    throw new DomainError('UNAUTHENTICATED', 'A bearer token is required');
  }
  const match = /^Bearer ([^\s]+)$/i.exec(authorization);
  if (!match) throw new DomainError('UNAUTHENTICATED', 'A bearer token is required');
  return verifyToken(match[1]);
}

export function optionalUser(request) {
  if (!request?.headers?.authorization) return undefined;
  return requireUser(request);
}

export function requireRole(request, role) {
  if (!USER_ROLES.includes(role)) {
    throw new DomainError('VALIDATION', 'A valid role is required');
  }
  const user = requireUser(request);
  if (user.role !== role) {
    throw new DomainError('FORBIDDEN', `The ${role} role is required`);
  }
  return user;
}
