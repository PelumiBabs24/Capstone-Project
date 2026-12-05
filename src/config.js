import { DomainError } from './services/domain/errors.js';

function readPort(value) {
  if (value === undefined || value === '') return 3000;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DomainError('VALIDATION', 'PORT must be a whole number between 1 and 65535');
  }
  return port;
}

export const PORT = readPort(process.env.PORT);
