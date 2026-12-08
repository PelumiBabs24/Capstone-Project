import { randomBytes, randomUUID } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { signToken } from '../lib/token.js';
import { hashPassword, verifyPassword } from '../lib/password.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_CREDENTIALS = 'Email or password is incorrect';
const DUMMY_PASSWORD_HASH = hashPassword(randomBytes(32).toString('hex'));

function validateRequestBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  return body;
}

function normalizeEmail(email) {
  if (typeof email !== 'string') {
    throw new DomainError('VALIDATION', 'email must be a valid email address');
  }
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !EMAIL_PATTERN.test(normalized)) {
    throw new DomainError('VALIDATION', 'email must be a valid email address');
  }
  return normalized;
}

function safeUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

function isDuplicateEmailError(error) {
  return error?.code === 'EMAIL_TAKEN' ||
    (error?.code === 'ERR_SQLITE_ERROR' && /UNIQUE constraint failed: users\.email/.test(error.message));
}

export function createAuthService(repository) {
  if (
    !repository ||
    typeof repository.createUser !== 'function' ||
    typeof repository.findUserByEmail !== 'function' ||
    typeof repository.findUserById !== 'function'
  ) {
    throw new DomainError('VALIDATION', 'repository must support user operations');
  }

  return {
    async signup(body) {
      const { email, password } = validateRequestBody(body);
      const normalizedEmail = normalizeEmail(email);
      if (typeof password !== 'string' || password.length < 8) {
        throw new DomainError('VALIDATION', 'password must contain at least 8 characters');
      }
      if (await repository.findUserByEmail(normalizedEmail)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }

      const user = {
        id: randomUUID(),
        email: normalizedEmail,
        passwordHash: await hashPassword(password),
        role: 'attendee',
      };
      let savedUser;
      try {
        savedUser = await repository.createUser(user);
      } catch (error) {
        if (isDuplicateEmailError(error)) {
          throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw error;
      }
      const publicUser = safeUser(savedUser);
      return { user: publicUser, token: signToken(publicUser) };
    },

    async provisionFirstOrganizer({ email, password }) {
      if (typeof repository.createFirstOrganizer !== 'function') {
        throw new DomainError('CONFIGURATION', 'Repository does not support organizer provisioning');
      }
      const normalizedEmail = normalizeEmail(email);
      if (typeof password !== 'string' || password.length < 8) {
        throw new DomainError('VALIDATION', 'password must contain at least 8 characters');
      }
      const user = {
        id: randomUUID(),
        email: normalizedEmail,
        passwordHash: await hashPassword(password),
        role: 'organizer',
      };
      let savedUser;
      try {
        savedUser = await repository.createFirstOrganizer(user);
      } catch (error) {
        if (isDuplicateEmailError(error)) {
          throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw error;
      }
      if (!savedUser) {
        throw new DomainError('ORGANIZER_ALREADY_EXISTS', 'An organizer account already exists');
      }
      return savedUser;
    },

    async login(body) {
      const { email, password } = validateRequestBody(body);
      const normalizedEmail = normalizeEmail(email);
      if (typeof password !== 'string') {
        throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS);
      }
      const user = await repository.findUserByEmail(normalizedEmail);
      const passwordMatches = await verifyPassword(
        password,
        user ? user.passwordHash : await DUMMY_PASSWORD_HASH,
      );
      if (!user || !passwordMatches) {
        throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS);
      }
      const publicUser = safeUser(user);
      return { user: publicUser, token: signToken(publicUser) };
    },

    async getCurrentUser(userId) {
      const user = await repository.findUserById(userId);
      if (!user) throw new DomainError('UNAUTHENTICATED', 'A valid bearer token is required');
      return safeUser(user);
    },
  };
}
