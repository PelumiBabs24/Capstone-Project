# Ticketly React frontend

This React/Vite app is the Build 7 browser client for the Event Ticketing API.
It uses the API through the `/api` Vite proxy and does not use mock event or
booking data.

Start the backend from the repository root:

```bash
AUTH_SECRET='replace-with-a-private-32-byte-or-longer-value' npm start
```

In another terminal:

```bash
cd event-ui
npm install
npm run dev
```

Open the URL Vite prints (normally `http://localhost:5173`). Do not reuse the
example secret in a deployed environment. The Node backend does not serve the
React production build; `npm run build` creates the standalone Vite output.

Frontend checks:

```bash
npm run lint
npm run build
```
