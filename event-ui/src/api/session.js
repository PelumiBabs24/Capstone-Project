const SESSION_KEY = 'ticketly.session';

function storage() {
  return globalThis.sessionStorage;
}

export function getSession() {
  try {
    const saved = storage()?.getItem(SESSION_KEY);
    if (!saved) return null;
    const session = JSON.parse(saved);
    if (
      typeof session.token !== 'string' ||
      typeof session.user?.id !== 'string' ||
      typeof session.user?.email !== 'string' ||
      !['attendee', 'organizer', 'staff'].includes(session.user?.role)
    ) {
      clearSession();
      return null;
    }
    return { token: session.token, user: session.user };
  } catch {
    clearSession();
    return null;
  }
}

export function saveSession({ token, user }) {
  if (
    typeof token !== 'string' ||
    !user ||
    typeof user.id !== 'string' ||
    typeof user.email !== 'string' ||
    !['attendee', 'organizer', 'staff'].includes(user.role)
  ) {
    throw new TypeError('A valid token and safe user object are required');
  }
  storage()?.setItem(SESSION_KEY, JSON.stringify({
    token,
    user: { id: user.id, email: user.email, role: user.role },
  }));
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function clearSession() {
  storage()?.removeItem(SESSION_KEY);
}
