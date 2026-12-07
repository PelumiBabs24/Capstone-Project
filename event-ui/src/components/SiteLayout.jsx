import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';

export function SiteLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function signOut() {
    logout();
    navigate('/');
  }

  return (
    <>
      <header className="site-header">
        <Link className="brand" to="/">Ticketly<span>.</span></Link>
        <nav aria-label="Main navigation">
          <NavLink to="/">Discover</NavLink>
          {user?.role === 'attendee' && <NavLink to="/tickets">My tickets</NavLink>}
          {user?.role === 'organizer' && <NavLink to="/organizer">Organizer</NavLink>}
          {user ? (
            <button className="button button-quiet" onClick={signOut} type="button">Sign out</button>
          ) : (
            <Link className="button button-primary" to="/login">Sign in</Link>
          )}
        </nav>
      </header>
      <Outlet />
      <footer className="site-footer">
        <span>Ticketly</span>
        <span>Discover something worth showing up for.</span>
      </footer>
    </>
  );
}

export function Loading({ label = 'Loading…' }) {
  return <p className="notice" role="status">{label}</p>;
}

export function Feedback({ children, kind = 'error' }) {
  if (!children) return null;
  return <p className={`feedback feedback-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</p>;
}
