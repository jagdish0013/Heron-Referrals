import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';

import { useAuth } from '../context/AuthContext';

export function MainLayout() {
  const { isAuthenticated, user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async (): Promise<void> => {
    await logout();
    void navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="header-left">
            <Link to={isAuthenticated ? '/dashboard' : '/login'} className="brand-link">
              Heron Referrals
            </Link>
            {isAuthenticated && user ? (
              <nav className="main-nav" aria-label="Primary navigation">
                <NavLink to="/dashboard" className="nav-link">
                  Dashboard
                </NavLink>
                {user.role === 'ADMIN' || user.role === 'COORDINATOR' ? (
                  <>
                    <NavLink to="/referrals" className="nav-link">
                      Referrals
                    </NavLink>
                    <NavLink to="/patients" className="nav-link">
                      Patients
                    </NavLink>
                  </>
                ) : null}
                {user.role === 'ADMIN' || user.role === 'CLINICIAN' ? (
                  <NavLink to="/triage" className="nav-link">
                    Triage Queue
                  </NavLink>
                ) : null}
                <NavLink to="/profile" className="nav-link">
                  Profile
                </NavLink>
                {user.role === 'ADMIN' ? (
                  <>
                    <NavLink to="/admin/triage-rules" className="nav-link">
                      Triage Rules
                    </NavLink>
                    <NavLink to="/admin/users" className="nav-link">
                      Users
                    </NavLink>
                    <NavLink to="/admin/settings" className="nav-link">
                      Settings
                    </NavLink>
                    <NavLink to="/admin/api-keys" className="nav-link">
                      API Keys
                    </NavLink>
                    <NavLink to="/admin/webhooks" className="nav-link">
                      Webhooks
                    </NavLink>
                    <NavLink to="/admin/audit-logs" className="nav-link">
                      Audit Logs
                    </NavLink>
                    <NavLink to="/admin/reports" className="nav-link">
                      Reports
                    </NavLink>
                    <NavLink to="/admin/exports" className="nav-link">
                      Exports
                    </NavLink>
                  </>
                ) : null}
                <NavLink to="/health" className="nav-link">
                  System Health
                </NavLink>
              </nav>
            ) : null}
          </div>

          <div className="header-right">
            {isAuthenticated && user ? (
              <div className="user-bar">
                <span className="user-meta">
                  {user.firstName} {user.lastName} ({user.organisationName})
                </span>
                <span className="role-badge">{user.role}</span>
                <button
                  type="button"
                  className="logout-button"
                  onClick={() => {
                    void handleLogout();
                  }}
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <Link to="/health" className="nav-link">
                System Health
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
