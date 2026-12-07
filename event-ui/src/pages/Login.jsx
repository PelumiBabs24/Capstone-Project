import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Feedback } from '../components/SiteLayout.jsx';
import { useAuth } from '../auth/useAuth.js';

export default function Login() {
  const { login, signup, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('attendee');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    const home = user.role === 'organizer' ? '/organizer' : user.role === 'attendee' ? '/tickets' : '/';
    navigate(location.state?.from?.pathname ?? home, { replace: true });
  }, [location.state, navigate, user]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (password.length < 8 && mode === 'signup') {
      setError('Your password must be at least 8 characters.');
      return;
    }
    setWorking(true);
    try {
      const account = mode === 'signup'
        ? await signup({ email, password, role })
        : await login({ email, password });
      const requestedPath = location.state?.from?.pathname;
      const fallback = account.role === 'organizer' ? '/organizer' : account.role === 'attendee' ? '/tickets' : '/';
      navigate(requestedPath ?? fallback, { replace: true });
    } catch (cause) {
      setError(cause.message);
    } finally {
      setWorking(false);
      setPassword('');
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="eyebrow">{mode === 'login' ? 'Welcome back' : 'Join the community'}</p>
        <h1>{mode === 'login' ? 'Sign in to Ticketly' : 'Create your account'}</h1>
        <p className="muted">Your next great experience starts here.</p>
        <div aria-label="Account action" className="auth-tabs" role="group">
          <button className={mode === 'login' ? 'selected' : ''} onClick={() => { setMode('login'); setError(''); }} type="button">Sign in</button>
          <button className={mode === 'signup' ? 'selected' : ''} onClick={() => { setMode('signup'); setError(''); }} type="button">Sign up</button>
        </div>
        <form onSubmit={submit}>
          <label>
            Email address
            <input autoComplete="email" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
          </label>
          <label>
            Password
            <input
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'signup' ? 8 : undefined}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {mode === 'signup' && (
            <label>
              Account type
              <select onChange={(event) => setRole(event.target.value)} value={role}>
                <option value="attendee">Attendee</option>
                <option value="organizer">Organizer</option>
                <option value="staff">Staff</option>
              </select>
            </label>
          )}
          <Feedback>{error}</Feedback>
          <button className="button button-primary button-full" disabled={working} type="submit">
            {working ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
        <p className="small muted">By continuing, you agree to keep your account details private.</p>
        <Link className="text-link" to="/">Browse events instead</Link>
      </section>
    </main>
  );
}
