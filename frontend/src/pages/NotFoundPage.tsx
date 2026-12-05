import { Link } from 'react-router-dom';

import { useAuth } from '../context/AuthContext';

export function NotFoundPage() {
  const { isAuthenticated } = useAuth();

  return (
    <section className="not-found">
      <h1>Page Not Found</h1>
      <p>The requested route does not exist.</p>
      <Link to={isAuthenticated ? '/dashboard' : '/login'} className="back-link">
        {isAuthenticated ? 'Return to Dashboard' : 'Go to Sign In'}
      </Link>
    </section>
  );
}
