import { createApp } from './http/app.js';
import { PORT } from './config.js';
import { createDatabase } from './db/connection.js';
import { SqliteRepository } from './repositories/sqlite.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createAuthService } from './services/authService.js';
import { getAuthSecret } from './lib/token.js';

getAuthSecret();
const database = createDatabase();
const repository = new SqliteRepository(database);
const eventService = createEventService(repository);
const bookingService = createBookingService(repository, createMockPaymentGateway());
const authService = createAuthService(repository);
const server = createApp({ eventService, bookingService, authService });
server.listen(PORT, () => {
  console.log(`Ticketing server listening on http://localhost:${PORT}`);
});

server.on('error', (error) => {
  console.error('Unable to start the ticketing server:', error.message);
  process.exitCode = 1;
});

server.on('close', () => database.close());
