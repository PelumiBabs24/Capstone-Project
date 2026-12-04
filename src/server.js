import { createApp } from './http/app.js';
import { PORT } from './config.js';

const server = createApp();
server.listen(PORT, () => {
  console.log(`Ticketing server listening on http://localhost:${PORT}`);
});

server.on('error', (error) => {
  console.error('Unable to start the ticketing server:', error.message);
  process.exitCode = 1;
});
