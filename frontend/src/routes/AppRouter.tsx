import { Navigate, Route, Routes } from 'react-router-dom';

import { ProtectedRoute } from '../components/ProtectedRoute';
import { MainLayout } from '../layouts/MainLayout';
import { AdminApiKeysPage } from '../pages/AdminApiKeysPage';
import { AdminAuditLogsPage } from '../pages/AdminAuditLogsPage';
import { AdminExportsPage } from '../pages/AdminExportsPage';
import { AdminReportsPage } from '../pages/AdminReportsPage';
import { AdminSettingsPage } from '../pages/AdminSettingsPage';
import { AdminTriageRulesPage } from '../pages/AdminTriageRulesPage';
import { AdminUsersPage } from '../pages/AdminUsersPage';
import { AdminWebhooksPage } from '../pages/AdminWebhooksPage';
import { DashboardPage } from '../pages/DashboardPage';
import { HomePage } from '../pages/HomePage';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PatientsPage } from '../pages/PatientsPage';
import { ProfilePage } from '../pages/ProfilePage';
import { ReferralDetailPage } from '../pages/ReferralDetailPage';
import { ReferralsPage } from '../pages/ReferralsPage';
import { TriageDetailPage } from '../pages/TriageDetailPage';
import { TriageQueuePage } from '../pages/TriageQueuePage';
import { UnauthorizedPage } from '../pages/UnauthorizedPage';

export function AppRouter() {
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/health" element={<HomePage />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />

        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/profile" element={<ProfilePage />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['ADMIN', 'COORDINATOR']} />}>
          <Route path="/patients" element={<PatientsPage />} />
          <Route path="/referrals" element={<ReferralsPage />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['ADMIN', 'COORDINATOR', 'CLINICIAN']} />}>
          <Route path="/referrals/:id" element={<ReferralDetailPage />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['ADMIN', 'CLINICIAN']} />}>
          <Route path="/triage" element={<TriageQueuePage />} />
          <Route path="/triage/:id" element={<TriageDetailPage />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['ADMIN']} />}>
          <Route path="/admin/triage-rules" element={<AdminTriageRulesPage />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/admin/settings" element={<AdminSettingsPage />} />
          <Route path="/admin/api-keys" element={<AdminApiKeysPage />} />
          <Route path="/admin/webhooks" element={<AdminWebhooksPage />} />
          <Route path="/admin/audit-logs" element={<AdminAuditLogsPage />} />
          <Route path="/admin/reports" element={<AdminReportsPage />} />
          <Route path="/admin/exports" element={<AdminExportsPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
