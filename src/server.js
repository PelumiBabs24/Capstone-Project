import { createApp } from './http/app.js';
import { PORT } from './config.js';
import { createDatabase } from './db/connection.js';
import { SqliteRepository } from './repositories/sqlite.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createAuthService } from './services/authService.js';
import { getAuthSecret } from './lib/token.js';
import { getTicketTokenSecret } from './lib/ticketToken.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { systemClock } from './lib/clock.js';
import { createMaintenanceJob } from './jobs/maintenance.js';
import { createSeatService } from './services/seatService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { createCheckinService } from './services/checkinService.js';

getAuthSecret();
const ticketTokenSecret = getTicketTokenSecret();
const database = createDatabase();
const repository = new SqliteRepository(database);
const seatService = createSeatService(repository);
const waitlistService = createWaitlistService(repository, {
  seatService,
  clock: systemClock,
});
const eventService = createEventService(repository, { clock: systemClock });
const bookingService = createBookingService(repository, createMockPaymentGateway(), {
  clock: systemClock,
  seatService,
  waitlistService,
  ticketTokenSecret,
});
const checkinService = createCheckinService(repository, {
  clock: systemClock,
  ticketTokenSecret,
});
const rateLimiter = createRateLimiter({ clock: systemClock });
const authService = createAuthService(repository);
const runMaintenance = createMaintenanceJob({ seatService, waitlistService, clock: systemClock });
const maintenanceTimer = setInterval(() => {
  runMaintenance().catch((error) => {
    console.error('Booking maintenance failed:', error);
  });
}, 60 * 1000);
maintenanceTimer.unref();
const server = createApp({
  eventService,
  bookingService,
  waitlistService,
  authService,
  checkinService,
  rateLimiter,
});
server.listen(PORT, () => {
  console.log(`Ticketing server listening on http://localhost:${PORT}`);
});

server.on('error', (error) => {
  console.error('Unable to start the ticketing server:', error.message);
  process.exitCode = 1;
});

server.on('close', () => database.close());
server.on('close', () => clearInterval(maintenanceTimer));
