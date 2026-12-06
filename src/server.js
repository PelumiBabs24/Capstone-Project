import { createApp } from './http/app.js';
import { PORT } from './config.js';
import { MemoryRepository } from './repositories/memory.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';

const repository = new MemoryRepository();
const eventService = createEventService(repository);
const bookingService = createBookingService(repository, createMockPaymentGateway());
const server = createApp({ eventService, bookingService });
server.listen(PORT, () => {
  console.log(`Ticketing server listening on http://localhost:${PORT}`);
});

server.on('error', (error) => {
  console.error('Unable to start the ticketing server:', error.message);
  process.exitCode = 1;
});
