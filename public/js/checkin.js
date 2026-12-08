const SESSION_KEY = 'ticketly.session';
const loginPanel = document.querySelector('#login-panel');
const checkinPanel = document.querySelector('#checkin-panel');
const loginForm = document.querySelector('#login-form');
const checkinForm = document.querySelector('#checkin-form');
const eventSelect = document.querySelector('#event-select');
const ticketCode = document.querySelector('#ticket-code');
const checkinSubmit = document.querySelector('#checkin-submit');
const cameraStart = document.querySelector('#camera-start');
const cameraPreview = document.querySelector('#camera-preview');
const pageStatus = document.querySelector('#page-status');
const pageError = document.querySelector('#page-error');
const checkinStatus = document.querySelector('#checkin-status');
const checkinError = document.querySelector('#checkin-error');
const cameraNote = document.querySelector('#camera-note');

let session = null;
let cameraStream = null;
let cameraFrame = 0;
let scanning = false;

function showMessage(target, message) {
  target.textContent = message;
  target.hidden = !message;
}

function showPageError(message) {
  showMessage(pageError, message);
  if (message) pageStatus.textContent = '';
}

function readSession() {
  const saved = sessionStorage.getItem(SESSION_KEY);
  if (!saved) return null;
  try {
    const value = JSON.parse(saved);
    if (
      typeof value.token !== 'string' ||
      typeof value.user?.id !== 'string' ||
      !['attendee', 'organizer', 'staff'].includes(value.user.role)
    ) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return { token: value.token, user: value.user };
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return null;
  }
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let payload = null;
  if (response.headers.get('content-type')?.includes('application/json')) {
    payload = await response.json();
  }
  if (!response.ok) {
    if (response.status === 401 && session) signOut();
    const retryAfter = response.headers.get('retry-after');
    const suffix = retryAfter ? ` Try again in ${retryAfter} seconds.` : '';
    const error = new Error(
      `${payload?.error?.message ?? `Request failed (${response.status}).`}${suffix}`,
    );
    error.code = payload?.error?.code;
    error.details = payload?.error?.details;
    throw error;
  }
  return payload;
}

function setEventControlsEnabled(enabled) {
  ticketCode.disabled = !enabled;
  checkinSubmit.disabled = !enabled;
  cameraStart.disabled = !enabled || !cameraSupported();
}

function cameraSupported() {
  return Boolean(
    window.isSecureContext &&
    navigator.mediaDevices?.getUserMedia &&
    typeof window.BarcodeDetector === 'function',
  );
}

async function populateAssignedEvents() {
  eventSelect.replaceChildren(new Option('Select an assigned event', ''));
  setEventControlsEnabled(false);
  const { events } = await request('/api/staff/events');
  for (const event of events) {
    const date = new Date(event.startsAt).toLocaleString();
    eventSelect.add(new Option(`${event.title} — ${event.city} — ${date}`, event.id));
  }
  if (events.length === 0) {
    cameraNote.textContent = 'No events are assigned to this staff account yet.';
  } else {
    cameraNote.textContent = cameraSupported()
      ? 'Choose an assigned event before entering or scanning a ticket.'
      : 'Choose an assigned event. Camera decoding is unavailable here; manual entry is ready.';
  }
}

async function activateStaffSession(nextSession) {
  session = nextSession;
  const { user } = await request('/api/auth/me');
  session = { token: nextSession.token, user };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  document.querySelector('#staff-user-id').textContent = user.id;
  loginPanel.hidden = true;
  checkinPanel.hidden = false;
  showPageError('');
  await populateAssignedEvents();
}

function signOut() {
  stopCamera();
  sessionStorage.removeItem(SESSION_KEY);
  session = null;
  checkinPanel.hidden = true;
  loginPanel.hidden = false;
  eventSelect.replaceChildren(new Option('Select an assigned event', ''));
  setEventControlsEnabled(false);
}

function stopCamera() {
  scanning = false;
  if (cameraFrame) cancelAnimationFrame(cameraFrame);
  cameraFrame = 0;
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  cameraPreview.srcObject = null;
  cameraPreview.hidden = true;
}

function formatCheckinTime(value) {
  if (!Number.isFinite(value)) return 'time unavailable';
  return new Date(value).toLocaleString();
}

async function checkInTicket() {
  showMessage(checkinError, '');
  showMessage(checkinStatus, '');
  const eventId = eventSelect.value;
  if (!eventId) {
    showMessage(checkinError, 'Select one of your assigned events first.');
    return;
  }
  const code = ticketCode.value.trim();
  if (!code) {
    showMessage(checkinError, 'Enter or scan a ticket code.');
    return;
  }
  try {
    const result = await request('/api/checkin', {
      method: 'POST',
      body: { eventId, ticketToken: code },
    });
    showMessage(
      checkinStatus,
      `Admission approved. Checked in at ${formatCheckinTime(result.checkedAt)}.`,
    );
    ticketCode.value = '';
  } catch (error) {
    const originalTime = error.code === 'DUPLICATE_CHECKIN'
      ? ` First checked in at ${formatCheckinTime(error.details?.checkedAt)}.`
      : '';
    showMessage(checkinError, `${error.message}${originalTime}`);
  }
}

async function scanWithCamera() {
  if (!eventSelect.value) {
    showMessage(checkinError, 'Select one of your assigned events first.');
    return;
  }
  if (!cameraSupported()) {
    cameraNote.textContent = 'Camera QR decoding is not supported here. Enter the code manually.';
    return;
  }

  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('qr_code')) {
      cameraNote.textContent = 'This browser cannot decode QR codes. Enter the code manually.';
      return;
    }
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    });
    cameraPreview.srcObject = cameraStream;
    cameraPreview.hidden = false;
    await cameraPreview.play();
    scanning = true;
    cameraNote.textContent = 'Point the camera at a ticket QR code.';

    const detectFrame = async () => {
      if (!scanning) return;
      try {
        if (cameraPreview.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          const codes = await detector.detect(cameraPreview);
          const value = codes.find((code) => typeof code.rawValue === 'string')?.rawValue;
          if (value) {
            ticketCode.value = value;
            stopCamera();
            await checkInTicket();
            return;
          }
        }
        cameraFrame = requestAnimationFrame(detectFrame);
      } catch {
        stopCamera();
        cameraNote.textContent = 'Camera decoding failed. Enter the ticket code manually.';
      }
    };
    cameraFrame = requestAnimationFrame(detectFrame);
  } catch {
    stopCamera();
    cameraNote.textContent = 'Camera access is unavailable. Enter the ticket code manually.';
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showPageError('');
  pageStatus.textContent = 'Signing in…';
  const form = new FormData(loginForm);
  try {
    const nextSession = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: form.get('email'),
        password: form.get('password'),
      },
    });
    await activateStaffSession(nextSession);
    loginForm.reset();
    pageStatus.textContent = 'Signed in. Select an assigned event to continue.';
  } catch (error) {
    showPageError(error.message);
  } finally {
    document.querySelector('#password').value = '';
  }
});

checkinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  await checkInTicket();
});

eventSelect.addEventListener('change', () => {
  stopCamera();
  setEventControlsEnabled(Boolean(eventSelect.value));
  showMessage(checkinError, '');
  showMessage(checkinStatus, '');
});

cameraStart.addEventListener('click', scanWithCamera);
document.querySelector('#sign-out').addEventListener('click', signOut);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera();
});

setEventControlsEnabled(false);
session = readSession();
if (session) {
  activateStaffSession(session).catch((error) => {
    signOut();
    showPageError(error.message);
  });
} else if (!cameraSupported()) {
  cameraNote.textContent = 'Camera decoding may be unavailable; manual code entry will always be supported.';
}
