import { Link } from 'react-router-dom';

import { ReferralDashboard } from '../components/ReferralDashboard';
import { useAuth } from '../context/AuthContext';

export function DashboardPage() {
  const { user, hasPermission } = useAuth();

  if (!user) {
    return null;
  }

  return (
    <section className="dashboard">
      <div className="dashboard-header">
        <div>
          <h1>
            Welcome, {user.firstName} {user.lastName}
          </h1>
          <p className="subtitle">
            {user.organisationName} ({user.organisationSlug})
          </p>
        </div>
        <span className="role-pill">{user.role}</span>
      </div>

      <div className="summary-grid">
        <div className="summary-card">
          <h2>Tenant &amp; Session Context</h2>
          <dl className="meta-list">
            <div>
              <dt>Organisation</dt>
              <dd>{user.organisationName}</dd>
            </div>
            <div>
              <dt>Organisation Timezone</dt>
              <dd>{user.organisationTimezone}</dd>
            </div>
            <div>
              <dt>Your Timezone</dt>
              <dd>{user.userTimezone}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd>{user.role}</dd>
            </div>
          </dl>
        </div>

        <div className="summary-card">
          <h2>Quick Actions</h2>
          <ul className="capability-list">
            {hasPermission('REFERRALS_INTAKE_VIEW') ? (
              <li>
                <Link to="/referrals">Upload &amp; manage referral intake</Link>
              </li>
            ) : null}
            {hasPermission('PATIENTS_VIEW') ? (
              <li>
                <Link to="/patients">Manage organisation patients</Link>
              </li>
            ) : null}
            {hasPermission('TRIAGE_QUEUE_VIEW') ? (
              <li>
                <Link to="/triage">Open clinician triage queue</Link>
              </li>
            ) : null}
            {hasPermission('TRIAGE_RULES_MANAGE') ? (
              <li>
                <Link to="/admin/triage-rules">Configure automated triage rules</Link>
              </li>
            ) : null}
            {hasPermission('USERS_MANAGE') ? (
              <li>
                <Link to="/admin/users">Manage organisation users and roles</Link>
              </li>
            ) : null}
            {hasPermission('ORGANISATION_SETTINGS_MANAGE') ? (
              <li>
                <Link to="/admin/settings">Configure organisation settings</Link>
              </li>
            ) : null}
            {hasPermission('API_KEYS_MANAGE') ? (
              <li>
                <Link to="/admin/api-keys">Manage partner API keys</Link>
              </li>
            ) : null}
            {hasPermission('WEBHOOKS_MANAGE') ? (
              <li>
                <Link to="/admin/webhooks">Manage outgoing webhooks &amp; deliveries</Link>
              </li>
            ) : null}
            {hasPermission('AUDIT_LOGS_VIEW') ? (
              <li>
                <Link to="/admin/audit-logs">Inspect immutable audit history</Link>
              </li>
            ) : null}
            {hasPermission('REPORTS_VIEW') ? (
              <li>
                <Link to="/admin/reports">View clinical &amp; operational reports</Link>
              </li>
            ) : null}
            {hasPermission('REPORTS_EXPORT') ? (
              <li>
                <Link to="/admin/exports">Generate asynchronous CSV exports</Link>
              </li>
            ) : null}
          </ul>
        </div>
      </div>

      <ReferralDashboard />
    </section>
  );
}
