import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <main className="empty-state not-found">
      <p className="eyebrow">404 · Page not found</p>
      <h1>We couldn’t find that page.</h1>
      <Link className="button button-primary" to="/">Explore events</Link>
    </main>
  );
}
