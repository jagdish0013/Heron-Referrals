import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as adminPhase6Api from '../src/api/adminPhase6';
import * as authApi from '../src/api/auth';
import { AuthProvider } from '../src/context/AuthContext';
import { RealtimeProvider } from '../src/context/RealtimeContext';
import { ToastProvider } from '../src/context/ToastContext';
import { AppRouter } from '../src/routes/AppRouter';
import type { AuthUser } from '../src/types/auth';

function createAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 1,
    firstName: 'Sarah',
    lastName: 'Jenkins',
    email: 'admin.heron.a@yopmail.com',
    role: 'ADMIN',
    userTimezone: 'Australia/Sydney',
    organisationId: 1,
    organisationName: 'Heron Specialist Clinic',
    organisationSlug: 'heron-clinic',
    organisationTimezone: 'Australia/Sydney',
    permissions: [
      'PROFILE_READ',
      'USERS_VIEW',
      'USERS_MANAGE',
      'ORGANISATION_SETTINGS_MANAGE',
      'TRIAGE_RULES_MANAGE',
      'REFERRALS_VIEW',
      'API_KEYS_MANAGE',
      'WEBHOOKS_MANAGE',
      'AUDIT_LOGS_VIEW',
      'REPORTS_VIEW',
      'REPORTS_EXPORT',
    ],
    ...overrides,
  };
}

function renderPhase6App(initialPath: string, user: AuthUser) {
  vi.spyOn(authApi, 'refreshSessionRequest').mockResolvedValue({
    accessToken: 'jwt-token',
    expiresIn: '15m',
    user,
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <RealtimeProvider>
            <MemoryRouter initialEntries={[initialPath]}>
              <AppRouter />
            </MemoryRouter>
          </RealtimeProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Phase 6 Admin UI Pages (API Keys, Webhooks, Audit Logs, Reports, Exports) & RBAC', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('blocks non-Admin roles from Phase 6 Admin routes', async () => {
    const coord = createAuthUser({
      id: 2,
      role: 'COORDINATOR',
      permissions: ['PROFILE_READ', 'COORDINATOR_ACCESS', 'REFERRALS_VIEW'],
    });
    renderPhase6App('/admin/api-keys', coord);
    await waitFor(() => {
      expect(screen.getByText('Access Denied')).toBeInTheDocument();
    });
  });

  it('supports API key creation (show once), listing, and confirmed revocation', async () => {
    const admin = createAuthUser();
    vi.spyOn(adminPhase6Api, 'listApiKeysRequest').mockResolvedValue([
      {
        id: 1,
        organisationId: 1,
        name: 'Existing Partner Key',
        keyPrefix: 'hrn_ro_11223344',
        permission: 'READ_ONLY',
        createdByUserId: 1,
        createdByName: 'Sarah Jenkins',
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        revokedByUserId: null,
        isActive: true,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ]);
    const createSpy = vi.spyOn(adminPhase6Api, 'createApiKeyRequest').mockResolvedValue({
      apiKey: {
        id: 2,
        organisationId: 1,
        name: 'PAS Sync Key',
        keyPrefix: 'hrn_rw_aabbccdd',
        permission: 'READ_WRITE',
        createdByUserId: 1,
        createdByName: 'Sarah Jenkins',
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        revokedByUserId: null,
        isActive: true,
        createdAt: '2026-12-04T00:00:00.000Z',
      },
      plaintextKey: 'hrn_rw_aabbccdd_supersecretkeyvalue123456',
    });
    const revokeSpy = vi.spyOn(adminPhase6Api, 'revokeApiKeyRequest').mockResolvedValue({
      id: 1,
      organisationId: 1,
      name: 'Existing Partner Key',
      keyPrefix: 'hrn_ro_11223344',
      permission: 'READ_ONLY',
      createdByUserId: 1,
      createdByName: 'Sarah Jenkins',
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: '2026-12-04T01:00:00.000Z',
      revokedByUserId: 1,
      isActive: false,
      createdAt: '2026-12-01T00:00:00.000Z',
    });

    renderPhase6App('/admin/api-keys', admin);

    await waitFor(() => {
      expect(screen.getByText('Existing Partner Key')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Key Name'), { target: { value: 'PAS Sync Key' } });
    fireEvent.change(screen.getByLabelText('Permission Scope'), {
      target: { value: 'READ_WRITE' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create API Key' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({ name: 'PAS Sync Key', permission: 'READ_WRITE' });
      expect(screen.getByTestId('created-api-key')).toHaveTextContent(
        'hrn_rw_aabbccdd_supersecretkeyvalue123456',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Revoke' }));

    await waitFor(() => {
      expect(revokeSpy).toHaveBeenCalledWith(1);
    });
  });

  it('supports Webhook subscription creation, secret rotation, and manual delivery retry', async () => {
    const admin = createAuthUser();
    vi.spyOn(adminPhase6Api, 'listWebhooksRequest').mockResolvedValue([
      {
        id: 1,
        organisationId: 1,
        name: 'Partner Webhook',
        targetUrl: 'https://partner.example.com/hook',
        events: ['referral.booked'],
        isEnabled: true,
        lastDeliveryAt: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);
    vi.spyOn(adminPhase6Api, 'listWebhookDeliveriesRequest').mockResolvedValue([
      {
        id: 10,
        organisationId: 1,
        webhookEventId: 20,
        webhookSubscriptionId: 1,
        subscriptionName: 'Partner Webhook',
        eventType: 'referral.booked',
        referralId: 101,
        status: 'FAILED',
        attemptCount: 2,
        maxAttempts: 5,
        nextRetryAt: '2026-12-04T05:00:00.000Z',
        lastAttemptAt: '2026-12-04T04:55:00.000Z',
        deliveredAt: null,
        responseStatusCode: 503,
        errorSummary: 'Endpoint responded with HTTP 503',
        createdAt: '2026-12-04T04:50:00.000Z',
      },
    ]);
    const retrySpy = vi.spyOn(adminPhase6Api, 'retryWebhookDeliveryRequest').mockResolvedValue({
      id: 10,
      organisationId: 1,
      webhookEventId: 20,
      webhookSubscriptionId: 1,
      subscriptionName: 'Partner Webhook',
      eventType: 'referral.booked',
      referralId: 101,
      status: 'PENDING',
      attemptCount: 2,
      maxAttempts: 5,
      nextRetryAt: null,
      lastAttemptAt: null,
      deliveredAt: null,
      responseStatusCode: 503,
      errorSummary: null,
      createdAt: '2026-12-04T04:50:00.000Z',
    });

    renderPhase6App('/admin/webhooks', admin);

    await waitFor(() => {
      expect(screen.getAllByText('Partner Webhook').length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText('Endpoint responded with HTTP 503')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(retrySpy).toHaveBeenCalledWith(10);
    });
  });

  it('renders Audit History, Reports Dashboard, and Async CSV Exports', async () => {
    const admin = createAuthUser();
    vi.spyOn(adminPhase6Api, 'listAuditLogsRequest').mockResolvedValue({
      data: [
        {
          id: 501,
          organisationId: 1,
          actorType: 'USER',
          actorUserId: 1,
          actorUser: {
            id: 1,
            fullName: 'Sarah Jenkins',
            email: 'admin.heron.a@yopmail.com',
            role: 'ADMIN',
          },
          actorApiKeyId: null,
          actorApiKey: null,
          entityType: 'TRIAGE_NOTE',
          entityId: 301,
          action: 'ACCESSED',
          beforeData: null,
          afterData: null,
          metadata: { accessType: 'READ' },
          ipAddress: '127.0.0.1',
          userAgent: 'vitest',
          createdAt: '2026-12-04T05:00:00.000Z',
        },
      ],
      pagination: { limit: 25, hasMore: false, nextCursor: null },
    });

    const { unmount } = renderPhase6App('/admin/audit-logs', admin);
    await waitFor(() => {
      expect(screen.getByText('ACCESSED')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Inspect' }));
    expect(screen.getByText(/Audit Entry Detail: TRIAGE_NOTE \/ ACCESSED/)).toBeInTheDocument();
    unmount();

    vi.spyOn(adminPhase6Api, 'getUrgentReferralsReportRequest').mockResolvedValue({
      organisationTimezone: 'Australia/Sydney',
      filters: { from: null, to: null },
      summary: {
        totalUrgentReferrals: 12,
        seenByDeadlineCount: 8,
        notSeenByDeadlineCount: 2,
        awaitingSeenCount: 2,
        bookedByDeadlineCount: 9,
        bookedLateCount: 1,
      },
      months: [
        {
          month: '2026-12',
          totalUrgentReferrals: 12,
          seenByDeadlineCount: 8,
          notSeenByDeadlineCount: 2,
          awaitingSeenCount: 2,
          bookedByDeadlineCount: 9,
          bookedLateCount: 1,
        },
      ],
      metricLimitation: 'Urgent booking deadline vs seen metric explanation.',
    });
    vi.spyOn(adminPhase6Api, 'getReferralsBySpecialtyReportRequest').mockResolvedValue({
      organisationTimezone: 'Australia/Sydney',
      filters: { from: null, to: null },
      totalReferrals: 25,
      rows: [{ month: '2026-12', specialty: 'Cardiology', referralCount: 25 }],
    });
    vi.spyOn(adminPhase6Api, 'getAverageBookingTimeReportRequest').mockResolvedValue({
      organisationTimezone: 'Australia/Sydney',
      filters: { from: null, to: null },
      totalBookedReferrals: 18,
      overallAverageDaysToBooked: 2.35,
      rows: [{ specialty: 'Cardiology', bookedCount: 18, averageDaysToBooked: 2.35 }],
      calculationMethod: 'Fractional elapsed days explanation.',
    });

    const reportsView = renderPhase6App('/admin/reports', admin);
    await waitFor(() => {
      expect(screen.getByText('2.35 days')).toBeInTheDocument();
      expect(
        screen.getByText('Urgent booking deadline vs seen metric explanation.'),
      ).toBeInTheDocument();
    });
    reportsView.unmount();

    vi.spyOn(adminPhase6Api, 'listReportExportsRequest').mockResolvedValue([
      {
        id: 1,
        organisationId: 1,
        requestedByUserId: 1,
        exportType: 'REFERRALS',
        filters: {},
        status: 'COMPLETED',
        recordCount: 150,
        failureSummary: null,
        startedAt: '2026-12-04T04:00:00.000Z',
        completedAt: '2026-12-04T04:01:00.000Z',
        expiresAt: '2026-12-05T04:01:00.000Z',
        createdAt: '2026-12-04T04:00:00.000Z',
      },
    ]);
    const createExportSpy = vi
      .spyOn(adminPhase6Api, 'createReportExportRequest')
      .mockResolvedValue({
        id: 2,
        organisationId: 1,
        requestedByUserId: 1,
        exportType: 'REFERRALS',
        filters: {},
        status: 'PENDING',
        recordCount: null,
        failureSummary: null,
        startedAt: null,
        completedAt: null,
        expiresAt: null,
        createdAt: '2026-12-04T05:00:00.000Z',
      });

    renderPhase6App('/admin/exports', admin);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Download CSV' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request CSV Export' }));
    await waitFor(() => {
      expect(createExportSpy).toHaveBeenCalledTimes(1);
    });
  });
});
