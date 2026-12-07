import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/api.js';
import { clearSession, getSession, saveSession } from '../api/session.js';
import { AuthContext } from './authContextValue.js';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getSession()));

  useEffect(() => {
    let active = true;
    const stored = getSession();
    if (!stored) return () => { active = false; };

    api.me()
      .then(({ user: currentUser }) => {
        if (active) {
          saveSession({ token: stored.token, user: currentUser });
          setUser(currentUser);
        }
      })
      .catch(() => {
        if (active) {
          clearSession();
          setUser(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, []);

  useEffect(() => {
    const expire = () => setUser(null);
    globalThis.addEventListener?.('ticketly:session-expired', expire);
    return () => globalThis.removeEventListener?.('ticketly:session-expired', expire);
  }, []);

  const login = useCallback(async (credentials) => {
    const session = await api.login(credentials);
    saveSession(session);
    setUser(session.user);
    return session.user;
  }, []);

  const signup = useCallback(async (credentials) => {
    const session = await api.signup(credentials);
    saveSession(session);
    setUser(session.user);
    return session.user;
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, login, signup, logout }), [
    user, loading, login, signup, logout,
  ]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
