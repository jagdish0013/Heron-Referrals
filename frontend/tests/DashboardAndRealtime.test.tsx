import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as authApi from '../src/api/auth';
import * as referralsApi from '../src/api/referrals';
import { AuthProvider } from '../src/context/AuthContext';
import {
  RealtimeProvider,
  type RealtimeSocketLike,
  type SocketFactory,
} from '../src/context/RealtimeContext';
import { ToastProvider } from '../src/context/ToastContext';
import { AppRouter } from '../src/routes/AppRouter';
import type { AuthUser } from '../src/types/auth';
import type { RealtimePresencePayload, RealtimeReferralEventPayload } from '../src/types/realtime';
import type { ReferralDetail, ReferralListItem } from '../src/types/referral';

class MockSocket implements RealtimeSocketLike {
  public connected = true;
  private listeners = new Map<string, Set<(...args: never[]) => void>>();

  public on(event: string, listener: (...args: never[]) => void): void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener);
    this.listeners.set(event, set);
  }

  public off(event: string, listener: (...args: never[]) => void): void {
    this.listeners.get(event)?.delete(listener);
  }

  public emit(event: string, ...args: unknown[]): void {
    if (event === 'referral:join') {
      const ack = args[1] as ((res: { ok: boolean; viewers: unknown[] }) => void) | undefined;
      if (ack) {
        ack({ ok: true, viewers: [] });
      }
    }
  }

  public disconnect(): void {
    this.connected = false;
  }

  public triggerServerEvent(event: string, payload: unknown): void {
    const set = this.listeners.get(event);
    if (!set) {
      return;
    }
    for (const listener of set) {
      (listener as (arg: unknown) => void)(payload);
    }
  }
}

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
      'CLINICIAN_ACCESS',
      'COORDINATOR_ACCESS',
      'TRIAGE_NOTES_ACCESS',
      'PATIENTS_VIEW',
      'PATIENTS_MANAGE',
      'REFERRALS_INTAKE_VIEW',
      'REFERRALS_INTAKE_MANAGE',
      'TRIAGE_RULES_MANAGE',
      'TRIAGE_REASSIGN',
      'TRIAGE_QUEUE_VIEW',
      'TRIAGE_DECIDE',
      'REFERRALS_VIEW',
      'REFERRALS_BOOK',
      'REFERRALS_MARK_SEEN',
      'WORKFLOW_HISTORY_VIEW',
    ],
    ...overrides,
  };
}

function makeListItem(overrides: Partial<ReferralListItem> = {}): ReferralListItem {
  return {
    id: 101,
    organisationId: 1,
    referenceNumber: 'REF-100001',
    version: 1,
    patientId: 201,
    patient: {
      id: 201,
      organisationId: 1,
      fullName: 'Ada Testwell',
      normalizedFullName: 'ada testwell',
      dateOfBirth: '1958-03-14',
      mrn: 'HR-204811',
      createdByUserId: 1,
      updatedByUserId: 1,
      createdAt: '2026-12-04T06:00:00.000Z',
      updatedAt: '2026-12-04T06:00:00.000Z',
    },
    originalFilename: 'ada-cardiology.pdf',
    fileSize: 4096,
    mimeType: 'application/pdf',
    receivedAt: '2026-12-04T06:00:00.000Z',
    state: 'AWAITING_TRIAGE',
    processingStatus: 'COMPLETED',
    processingError: null,
    patientMatchStatus: 'MATCH_FOUND',
    extractedPatientName: 'Ada Testwell',
    mrn: 'HR-204811',
    referringPractice: 'Harbour Heart Clinic',
    referringDoctor: 'Dr Hart',
    urgency: 'Urgent',
    specialty: 'Cardiology',
    assignedClinicians: [
      { id: 3, fullName: 'Dr Marcus Chen', role: 'CLINICIAN', status: 'PENDING' },
    ],
    triagePriority: 'URGENT',
    requiredAcceptanceCount: 1,
    currentAcceptanceCount: 0,
    submittedAt: '2026-12-04T06:05:00.000Z',
    urgentDeadlineHours: 48,
    urgentDeadlineAt: '2026-12-06T06:00:00.000Z',
    urgentDeadlineTimezone: 'Australia/Sydney',
    isOverdue: true,
    bookingStatus: 'UNBOOKED',
    appointmentAt: null,
    bookedLate: null,
    createdAt: '2026-12-04T06:00:00.000Z',
    updatedAt: '2026-12-04T06:10:00.000Z',
    ...overrides,
  };
}

function makeDetail(overrides: Partial<ReferralDetail> = {}): ReferralDetail {
  return {
    id: 101,
    organisationId: 1,
    referenceNumber: 'REF-100001',
    version: 2,
    patientId: 201,
    patient: {
      id: 201,
      organisationId: 1,
      fullName: 'Ada Testwell',
      normalizedFullName: 'ada testwell',
      dateOfBirth: '1958-03-14',
      mrn: 'HR-204811',
      createdByUserId: 1,
      updatedByUserId: 1,
      createdAt: '2026-12-04T06:00:00.000Z',
      updatedAt: '2026-12-04T06:00:00.000Z',
    },
    originalFilename: 'ada-cardiology.pdf',
    fileSize: 4096,
    mimeType: 'application/pdf',
    receivedAt: '2026-12-04T06:00:00.000Z',
    state: 'TRIAGED',
    processingStatus: 'COMPLETED',
    processingError: null,
    processingAttempts: 1,
    processedAt: '2026-12-04T06:01:00.000Z',
    patientMatchStatus: 'MATCH_FOUND',
    patientMatchReason: 'MRN',
    suggestedPatientIds: [201],
    suggestedPatients: [],
    extraction: {
      rawTextLength: 320,
      extractedFields: {
        patientName: { value: 'Ada Testwell', confidence: 0.95, status: 'EXTRACTED' },
        dateOfBirth: { value: '1958-03-14', confidence: 0.95, status: 'EXTRACTED' },
        mrn: { value: 'HR-204811', confidence: 0.97, status: 'EXTRACTED' },
        referringPractice: { value: 'Harbour Heart Clinic', confidence: 0.9, status: 'EXTRACTED' },
        referringDoctor: { value: 'Dr Hart', confidence: 0.9, status: 'EXTRACTED' },
        letterDate: { value: '2026-12-01', confidence: 0.94, status: 'EXTRACTED' },
        urgency: { value: 'Urgent', confidence: 0.92, status: 'EXTRACTED' },
        specialty: { value: 'Cardiology', confidence: 0.94, status: 'EXTRACTED' },
      },
      manualCorrections: null,
      correctedByUserId: null,
      correctedAt: null,
    },
    referringPractice: 'Harbour Heart Clinic',
    referringDoctor: 'Dr Hart',
    letterDate: '2026-12-01',
    urgency: 'Urgent',
    specialty: 'Cardiology',
    assignedClinicians: [
      { id: 3, fullName: 'Dr Marcus Chen', role: 'CLINICIAN', status: 'ACCEPTED' },
    ],
    submittedByUserId: 2,
    submittedAt: '2026-12-04T06:05:00.000Z',
    currentTriageCycle: 1,
    appliedTriageRuleId: 11,
    triagePriority: 'URGENT',
    requiredAcceptanceCount: 1,
    currentAcceptanceCount: 1,
    onHoldReason: null,
    rejectionReason: null,
    urgentDeadlineHours: 48,
    urgentDeadlineAt: '2026-12-06T06:00:00.000Z',
    urgentDeadlineTimezone: 'Australia/Sydney',
    isOverdue: false,
    bookingStatus: 'UNBOOKED',
    appointmentAt: null,
    appointmentReference: null,
    bookedByUserId: null,
    bookedAt: null,
    bookedLate: null,
    seenByUserId: null,
    seenAt: null,
    seenByDeadline: null,
    createdByUserId: 1,
    updatedByUserId: 1,
    createdAt: '2026-12-04T06:00:00.000Z',
    updatedAt: '2026-12-04T06:10:00.000Z',
    ...overrides,
  };
}

function renderDashboardApp(initialPath: string, user: AuthUser, socketFactory?: SocketFactory) {
  vi.spyOn(authApi, 'refreshSessionRequest').mockResolvedValue({
    accessToken: 'test-access-token',
    expiresIn: '15m',
    user,
  });

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <RealtimeProvider socketFactory={socketFactory} enableInTests={Boolean(socketFactory)}>
            <MemoryRouter initialEntries={[initialPath]}>
              <AppRouter />
            </MemoryRouter>
          </RealtimeProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Phase 5 Referral Management Dashboard, Filters, Realtime, Presence & Concurrency', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders dashboard columns, supports filtering, sorting, pagination, empty and error states', async () => {
    const adminUser = createAuthUser({ role: 'ADMIN' });
    vi.spyOn(referralsApi, 'listAssigneesRequest').mockResolvedValue([
      { id: 3, firstName: 'Marcus', lastName: 'Chen', role: 'CLINICIAN' },
    ]);

    const listSpy = vi
      .spyOn(referralsApi, 'listReferralsRequest')
      .mockResolvedValueOnce({
        data: [makeListItem()],
        pagination: { page: 1, limit: 10, total: 2, totalPages: 2 },
      })
      .mockResolvedValueOnce({
        data: [makeListItem({ id: 102, referenceNumber: 'REF-200002', state: 'BOOKED' })],
        pagination: { page: 2, limit: 10, total: 2, totalPages: 2 },
      })
      .mockResolvedValueOnce({
        data: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
      })
      .mockRejectedValueOnce(new Error('Database timeout'));

    renderDashboardApp('/dashboard', adminUser);

    await waitFor(
      () => {
        expect(screen.getByText('REF-100001')).toBeInTheDocument();
        expect(screen.getByText('Ada Testwell')).toBeInTheDocument();
        expect(screen.getByText('Harbour Heart Clinic')).toBeInTheDocument();
        expect(screen.getByText('Dr Hart')).toBeInTheDocument();
        expect(screen.getByText(/Dr Marcus Chen/)).toBeInTheDocument();
        expect(screen.getByText('OVERDUE')).toBeInTheDocument();
        expect(screen.getByText('Page 1 of 2 (2 total)')).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    // Pagination Next
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(
      () => {
        expect(screen.getByText('REF-200002')).toBeInTheDocument();
        expect(screen.getByText('Page 2 of 2 (2 total)')).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    // Filter triggers empty state
    fireEvent.change(screen.getByLabelText('Specialty'), { target: { value: 'Neurology' } });
    await waitFor(
      () => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ specialty: 'Neurology', page: 1 }),
        );
        expect(screen.getByText('No referrals match your current filters.')).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    // Sort triggers error alert
    fireEvent.change(screen.getByLabelText('Sort By'), { target: { value: 'patientName' } });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Database timeout');
    });
  }, 15_000);

  it('renders Clinician dashboard and blocks Coordinator from triage notes on Detail page', async () => {
    const clinicianUser = createAuthUser({
      id: 3,
      role: 'CLINICIAN',
      permissions: [
        'PROFILE_READ',
        'CLINICIAN_ACCESS',
        'TRIAGE_NOTES_ACCESS',
        'TRIAGE_QUEUE_VIEW',
        'TRIAGE_DECIDE',
        'REFERRALS_VIEW',
        'REFERRALS_MARK_SEEN',
        'WORKFLOW_HISTORY_VIEW',
      ],
    });

    vi.spyOn(referralsApi, 'listAssigneesRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'listReferralsRequest').mockResolvedValue({
      data: [makeListItem()],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    const { unmount } = renderDashboardApp('/dashboard', clinicianUser);
    await waitFor(() => {
      expect(screen.getByText('REF-100001')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Triage' })).toHaveAttribute('href', '/triage/101');
    });
    unmount();

    // Coordinator opens /referrals/101 -> sees Sections A-F, NEVER fetches or sees triage notes
    const coordinatorUser = createAuthUser({
      id: 2,
      role: 'COORDINATOR',
      permissions: [
        'PROFILE_READ',
        'COORDINATOR_ACCESS',
        'PATIENTS_VIEW',
        'PATIENTS_MANAGE',
        'REFERRALS_INTAKE_VIEW',
        'REFERRALS_INTAKE_MANAGE',
        'REFERRALS_VIEW',
        'REFERRALS_BOOK',
        'WORKFLOW_HISTORY_VIEW',
      ],
    });

    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-pdf'),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(referralsApi, 'fetchReferralLetterBlob').mockResolvedValue(
      new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    );
    vi.spyOn(referralsApi, 'getReferralRequest').mockResolvedValue(makeDetail());
    vi.spyOn(referralsApi, 'getReferralPresenceRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'getTriageDetailsRequest').mockResolvedValue({
      referralId: 101,
      state: 'TRIAGED',
      currentTriageCycle: 1,
      triagePriority: 'URGENT',
      requiredAcceptanceCount: 1,
      currentAcceptanceCount: 1,
      submittedByUserId: 2,
      submittedAt: '2026-12-04T06:05:00.000Z',
      onHoldReason: null,
      rejectionReason: null,
      evaluation: null,
      assignments: [],
      decisions: [],
      canCurrentUserTriage: false,
    });
    vi.spyOn(referralsApi, 'listBookingsRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'listWorkflowHistoryRequest').mockResolvedValue([]);
    const notesSpy = vi.spyOn(referralsApi, 'listTriageNotesRequest');

    renderDashboardApp('/referrals/101', coordinatorUser);
    await waitFor(() => {
      expect(screen.getByText('A. Referral Information')).toBeInTheDocument();
      expect(screen.getByText('E. Triage Information')).toBeInTheDocument();
      expect(screen.getByText('F. Referral History')).toBeInTheDocument();
    });
    expect(notesSpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/Clinical Triage Notes/)).not.toBeInTheDocument();
  });

  it('handles Socket.IO real-time updates, presence banner updates, and HTTP 409 version conflict reload', async () => {
    const coordUser = createAuthUser({
      id: 2,
      firstName: 'Cara',
      lastName: 'Coord',
      role: 'COORDINATOR',
      permissions: [
        'PROFILE_READ',
        'COORDINATOR_ACCESS',
        'PATIENTS_VIEW',
        'PATIENTS_MANAGE',
        'REFERRALS_INTAKE_VIEW',
        'REFERRALS_INTAKE_MANAGE',
        'REFERRALS_VIEW',
        'REFERRALS_BOOK',
        'WORKFLOW_HISTORY_VIEW',
      ],
    });

    const mockSocket = new MockSocket();
    const socketFactory: SocketFactory = () => mockSocket;

    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-pdf'),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(referralsApi, 'fetchReferralLetterBlob').mockResolvedValue(
      new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    );

    const getDetailSpy = vi
      .spyOn(referralsApi, 'getReferralRequest')
      .mockResolvedValueOnce(makeDetail({ version: 2 }))
      .mockResolvedValueOnce(makeDetail({ version: 3, state: 'BOOKED', bookingStatus: 'BOOKED' }));

    vi.spyOn(referralsApi, 'getReferralPresenceRequest').mockResolvedValue([
      {
        userId: 2,
        fullName: 'Cara Coord',
        role: 'COORDINATOR',
        joinedAt: '2026-12-04T06:00:00.000Z',
      },
    ]);
    vi.spyOn(referralsApi, 'getTriageDetailsRequest').mockResolvedValue({
      referralId: 101,
      state: 'TRIAGED',
      currentTriageCycle: 1,
      triagePriority: 'URGENT',
      requiredAcceptanceCount: 1,
      currentAcceptanceCount: 1,
      submittedByUserId: 2,
      submittedAt: '2026-12-04T06:05:00.000Z',
      onHoldReason: null,
      rejectionReason: null,
      evaluation: null,
      assignments: [],
      decisions: [],
      canCurrentUserTriage: false,
    });
    vi.spyOn(referralsApi, 'listBookingsRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'listWorkflowHistoryRequest').mockResolvedValue([]);

    const conflictResponse = new AxiosError('Conflict', '409', undefined, undefined, {
      status: 409,
      statusText: 'Conflict',
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
      data: {
        success: false,
        code: 'REFERRAL_VERSION_CONFLICT',
        message:
          'This referral has been updated by another user. Please reload the latest information before making further changes.',
        currentVersion: 3,
      },
    });
    const bookSpy = vi
      .spyOn(referralsApi, 'bookAppointmentRequest')
      .mockRejectedValueOnce(conflictResponse);

    renderDashboardApp('/referrals/101', coordUser, socketFactory);

    await waitFor(() => {
      expect(screen.getByText(/Cara Coord \(COORDINATOR\)/)).toBeInTheDocument();
      expect(screen.getByText(/Version 2/)).toBeInTheDocument();
    });

    // Server emits presence update when another clinician joins
    act(() => {
      const presencePayload: RealtimePresencePayload = {
        referralId: 101,
        viewers: [
          {
            userId: 2,
            fullName: 'Cara Coord',
            role: 'COORDINATOR',
            joinedAt: '2026-12-04T06:00:00.000Z',
          },
          {
            userId: 3,
            fullName: 'Dr Marcus Chen',
            role: 'CLINICIAN',
            joinedAt: '2026-12-04T06:02:00.000Z',
          },
        ],
      };
      mockSocket.triggerServerEvent('presence:updated', presencePayload);
    });

    await waitFor(() => {
      expect(screen.getByText(/Dr Marcus Chen \(CLINICIAN\)/)).toBeInTheDocument();
    });

    // Triggering booking hits 409 REFERRAL_VERSION_CONFLICT -> shows conflict alert + Reload button
    fireEvent.change(screen.getByLabelText('Appointment Date & Time'), {
      target: { value: '2026-12-10T10:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Booking' }));

    await waitFor(() => {
      expect(bookSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('alert')).toHaveTextContent('Update Conflict Detected:');
      expect(screen.getByRole('button', { name: 'Reload Latest Referral' })).toBeInTheDocument();
    });

    // Real-time event from another actor invalidates queries and displays toast
    act(() => {
      const eventPayload: RealtimeReferralEventPayload = {
        eventType: 'referral.booked',
        organisationId: 1,
        referralId: 101,
        referenceNumber: 'REF-100001',
        state: 'BOOKED',
        previousState: 'TRIAGED',
        version: 3,
        actorUserId: 99,
        occurredAt: '2026-12-04T06:15:00.000Z',
      };
      mockSocket.triggerServerEvent('referral:event', eventPayload);
    });

    await waitFor(() => {
      expect(getDetailSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText(/Version 3/)).toBeInTheDocument();
      expect(screen.getByText('Referral REF-100001 appointment booked.')).toBeInTheDocument();
    });
  });
});
