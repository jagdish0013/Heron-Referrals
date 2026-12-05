import { Link } from 'react-router-dom';

export function UnauthorizedPage() {
  return (
    <section className="not-found">
      <h1>Access Denied</h1>
      <p>You do not have permission to view this page.</p>
      <Link to="/dashboard" className="back-link">
        Return to Dashboard
      </Link>
    </section>
  );
}
