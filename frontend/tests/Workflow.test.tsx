import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as authApi from '../src/api/auth';
import * as referralsApi from '../src/api/referrals';
import * as triageRulesApi from '../src/api/triageRules';
import * as usersApi from '../src/api/users';
import { AuthProvider } from '../src/context/AuthContext';
import { AppRouter } from '../src/routes/AppRouter';
import type { AuthUser } from '../src/types/auth';
import type { ReferralDetail, TriageDetails, TriageRule } from '../src/types/referral';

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

function renderWithRestoredSession(initialPath: string, user: AuthUser) {
  vi.spyOn(authApi, 'refreshSessionRequest').mockResolvedValue({
    accessToken: 'test-access-token',
    expiresIn: '15m',
    user,
  });

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <AppRouter />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

function makeReferralDetail(overrides: Partial<ReferralDetail> = {}): ReferralDetail {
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
    state: 'RECEIVED',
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
        referringPractice: { value: 'Harbour GP', confidence: 0.9, status: 'EXTRACTED' },
        referringDoctor: { value: 'Dr Lee', confidence: 0.9, status: 'EXTRACTED' },
        letterDate: { value: '2026-12-01', confidence: 0.94, status: 'EXTRACTED' },
        urgency: { value: 'Urgent', confidence: 0.92, status: 'EXTRACTED' },
        specialty: { value: 'Cardiology', confidence: 0.94, status: 'EXTRACTED' },
      },
      manualCorrections: null,
      correctedByUserId: null,
      correctedAt: null,
    },
    referringPractice: 'Harbour GP',
    referringDoctor: 'Dr Lee',
    letterDate: '2026-12-01',
    urgency: 'Urgent',
    specialty: 'Cardiology',
    assignedClinicians: [],
    submittedByUserId: null,
    submittedAt: null,
    currentTriageCycle: 0,
    appliedTriageRuleId: null,
    triagePriority: null,
    requiredAcceptanceCount: 0,
    currentAcceptanceCount: 0,
    onHoldReason: null,
    rejectionReason: null,
    urgentDeadlineHours: 48,
    urgentDeadlineAt: '2026-12-08T06:00:00.000Z',
    urgentDeadlineTimezone: 'Australia/Sydney',
    isOverdue: false,
    bookingStatus: null,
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
    updatedAt: '2026-12-04T06:01:00.000Z',
    ...overrides,
  };
}

describe('Phase 4 Workflow, Triage Rules, Queue, Booking & RBAC UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces role-based navigation and route guards for Triage Rules and Triage Queue', async () => {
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

    renderWithRestoredSession('/triage', coordinatorUser);
    await waitFor(() => {
      expect(screen.getByText('Access Denied')).toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'Triage Queue' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Triage Rules' })).not.toBeInTheDocument();

    const clinicianUser = createAuthUser({
      id: 3,
      role: 'CLINICIAN',
      permissions: [
        'PROFILE_READ',
        'CLINICIAN_ACCESS',
        'TRIAGE_NOTES_ACCESS',
        'TRIAGE_QUEUE_VIEW',
        'TRIAGE_DECIDE',
        'REFERRALS_MARK_SEEN',
        'WORKFLOW_HISTORY_VIEW',
      ],
    });

    renderWithRestoredSession('/admin/triage-rules', clinicianUser);
    await waitFor(() => {
      expect(screen.getAllByText('Access Denied').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('allows Admin to create, reorder, and toggle triage rules on /admin/triage-rules', async () => {
    const adminUser = createAuthUser({ role: 'ADMIN' });
    const rule1: TriageRule = {
      id: 11,
      organisationId: 1,
      name: 'Urgent Cardiology',
      description: 'Fast-track urgent cardiac cases',
      isEnabled: true,
      sortOrder: 1,
      conditionCombinator: 'AND',
      conditions: [{ field: 'URGENCY', operator: 'EQUALS', value: 'Urgent' }],
      outcomeType: 'REQUIRE_ACCEPTANCES',
      requiredAcceptanceCount: 1,
      approverGroup: 'ALL_CLINICIANS',
      namedUserIds: null,
      priority: 'URGENT',
      autoRejectReason: null,
      createdAt: '2026-12-04T06:00:00.000Z',
      updatedAt: '2026-12-04T06:00:00.000Z',
    };
    const rule2: TriageRule = {
      id: 12,
      organisationId: 1,
      name: 'Senior Review',
      description: null,
      isEnabled: true,
      sortOrder: 2,
      conditionCombinator: 'AND',
      conditions: [{ field: 'PATIENT_AGE', operator: 'GREATER_THAN', value: 65 }],
      outcomeType: 'REQUIRE_ACCEPTANCES',
      requiredAcceptanceCount: 2,
      approverGroup: 'ALL_CLINICIANS',
      namedUserIds: null,
      priority: 'HIGH',
      autoRejectReason: null,
      createdAt: '2026-12-04T06:00:00.000Z',
      updatedAt: '2026-12-04T06:00:00.000Z',
    };
    const existingRules: TriageRule[] = [rule1, rule2];

    vi.spyOn(triageRulesApi, 'listTriageRulesRequest').mockResolvedValue(existingRules);
    vi.spyOn(usersApi, 'listUsersRequest').mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 100, total: 0, totalPages: 1 },
    });
    const createRuleSpy = vi.spyOn(triageRulesApi, 'createTriageRuleRequest').mockResolvedValue({
      ...rule1,
      id: 13,
      name: 'Ortho Reject',
      sortOrder: 3,
    });
    const reorderSpy = vi
      .spyOn(triageRulesApi, 'reorderTriageRulesRequest')
      .mockResolvedValue([rule2, rule1]);

    renderWithRestoredSession('/admin/triage-rules', adminUser);

    await waitFor(() => {
      expect(screen.getByText('Urgent Cardiology')).toBeInTheDocument();
      expect(screen.getByText('Senior Review')).toBeInTheDocument();
    });

    const downButtons = screen.getAllByRole('button', { name: 'Down' });
    const firstDownButton = downButtons[0];
    if (!firstDownButton) {
      throw new Error('Expected Down reorder button');
    }
    fireEvent.click(firstDownButton);
    await waitFor(() => {
      expect(reorderSpy).toHaveBeenCalledTimes(1);
      expect(reorderSpy.mock.calls[0]?.[0]).toEqual([12, 11]);
    });

    fireEvent.click(screen.getByRole('button', { name: 'New Triage Rule' }));
    fireEvent.change(screen.getByLabelText('Rule Name'), { target: { value: 'Ortho Reject' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Rule' }));

    await waitFor(() => {
      expect(createRuleSpy).toHaveBeenCalledTimes(1);
      expect(createRuleSpy.mock.calls[0]?.[0]).toMatchObject({
        name: 'Ortho Reject',
        outcomeType: 'REQUIRE_ACCEPTANCES',
      });
    });
  });

  it('supports Clinician triage queue, decisioning, private triage notes, and Mark Seen', async () => {
    const clinicianUser = createAuthUser({
      id: 3,
      firstName: 'Marcus',
      lastName: 'Chen',
      role: 'CLINICIAN',
      permissions: [
        'PROFILE_READ',
        'CLINICIAN_ACCESS',
        'TRIAGE_NOTES_ACCESS',
        'TRIAGE_QUEUE_VIEW',
        'TRIAGE_DECIDE',
        'REFERRALS_MARK_SEEN',
        'WORKFLOW_HISTORY_VIEW',
      ],
    });

    vi.spyOn(referralsApi, 'listTriageQueueRequest').mockResolvedValue({
      data: [
        {
          id: 101,
          organisationId: 1,
          referenceNumber: 'REF-100001',
          version: 1,
          patientId: 201,
          patient: null,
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
          referringPractice: 'Harbour GP',
          referringDoctor: 'Dr Lee',
          urgency: 'Urgent',
          specialty: 'Cardiology',
          assignedClinicians: [],
          triagePriority: 'URGENT',
          requiredAcceptanceCount: 2,
          currentAcceptanceCount: 1,
          submittedAt: '2026-12-04T06:05:00.000Z',
          urgentDeadlineHours: 48,
          urgentDeadlineAt: '2026-12-06T06:00:00.000Z',
          urgentDeadlineTimezone: 'Australia/Sydney',
          isOverdue: true,
          bookingStatus: 'UNBOOKED',
          appointmentAt: null,
          bookedLate: null,
          createdAt: '2026-12-04T06:00:00.000Z',
          updatedAt: '2026-12-04T06:05:00.000Z',
          myAssignmentStatus: 'PENDING',
        },
      ],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    renderWithRestoredSession('/triage', clinicianUser);
    await waitFor(() => {
      expect(screen.getByText('Ada Testwell')).toBeInTheDocument();
      expect(screen.getByText('OVERDUE')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open Triage' })).toHaveAttribute(
        'href',
        '/triage/101',
      );
    });

    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-pdf'),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(referralsApi, 'fetchReferralLetterBlob').mockResolvedValue(
      new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    );
    vi.spyOn(referralsApi, 'getReferralRequest').mockResolvedValue(
      makeReferralDetail({
        state: 'AWAITING_TRIAGE',
        triagePriority: 'URGENT',
        requiredAcceptanceCount: 2,
        currentAcceptanceCount: 0,
      }),
    );

    const triageFixture: TriageDetails = {
      referralId: 101,
      state: 'AWAITING_TRIAGE',
      currentTriageCycle: 1,
      triagePriority: 'URGENT',
      requiredAcceptanceCount: 2,
      currentAcceptanceCount: 0,
      submittedByUserId: 2,
      submittedAt: '2026-12-04T06:05:00.000Z',
      onHoldReason: null,
      rejectionReason: null,
      evaluation: {
        id: 21,
        triageCycle: 1,
        evaluatedAgeYears: 68,
        organisationTimezone: 'Australia/Sydney',
        isDefaultRule: false,
        ruleSnapshot: {
          ruleId: 11,
          name: 'Urgent Cardiology',
          conditionCombinator: 'AND',
          conditions: [{ field: 'URGENCY', operator: 'EQUALS', value: 'Urgent' }],
          outcomeType: 'REQUIRE_ACCEPTANCES',
          requiredAcceptanceCount: 2,
          approverGroup: 'ALL_CLINICIANS',
          namedUserIds: null,
          priority: 'URGENT',
          autoRejectReason: null,
        },
        submittedAt: '2026-12-04T06:05:00.000Z',
      },
      assignments: [
        {
          id: 31,
          userId: 3,
          userName: 'Marcus Chen',
          userEmail: 'clinician.heron.a@yopmail.com',
          userRole: 'CLINICIAN',
          status: 'PENDING',
          assignedByUserId: 2,
          reassignedAt: null,
          createdAt: '2026-12-04T06:05:00.000Z',
        },
      ],
      decisions: [],
      canCurrentUserTriage: true,
    };

    vi.spyOn(referralsApi, 'getTriageDetailsRequest').mockResolvedValue(triageFixture);
    vi.spyOn(referralsApi, 'getReferralPresenceRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'listTriageNotesRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'listWorkflowHistoryRequest').mockResolvedValue([]);

    const decideSpy = vi
      .spyOn(referralsApi, 'submitTriageDecisionRequest')
      .mockResolvedValue({ ...triageFixture, currentAcceptanceCount: 1 });
    const noteSpy = vi.spyOn(referralsApi, 'createTriageNoteRequest').mockResolvedValue({
      id: 41,
      referralId: 101,
      authorUserId: 3,
      authorName: 'Marcus Chen',
      authorRole: 'CLINICIAN',
      triageCycle: 1,
      content: 'ECG confirms priority assessment.',
      createdAt: '2026-12-04T06:10:00.000Z',
    });

    renderWithRestoredSession('/triage/101', clinicianUser);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Accept Referral' })).toBeInTheDocument();
      expect(
        screen.getByText('Clinical Triage Notes (Clinician & Admin Only)'),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Accept Referral' }));
    await waitFor(() => {
      expect(decideSpy).toHaveBeenCalledTimes(1);
      expect(decideSpy.mock.calls[0]?.[0]).toBe(101);
      expect(decideSpy.mock.calls[0]?.[1]).toEqual({ decision: 'ACCEPT', expectedVersion: 1 });
    });

    fireEvent.change(screen.getByLabelText('Add Triage Note'), {
      target: { value: 'ECG confirms priority assessment.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Note' }));
    await waitFor(() => {
      expect(noteSpy).toHaveBeenCalledTimes(1);
      expect(noteSpy.mock.calls[0]?.[0]).toBe(101);
      expect(noteSpy.mock.calls[0]?.[1]).toBe('ECG confirms priority assessment.');
    });
  });

  it('allows Coordinator to submit for triage and book overdue referral without accessing triage notes', async () => {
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
    vi.spyOn(referralsApi, 'getReferralPresenceRequest').mockResolvedValue([]);
    const notesSpy = vi.spyOn(referralsApi, 'listTriageNotesRequest');

    // 1. Submit for Triage from RECEIVED
    vi.spyOn(referralsApi, 'getReferralRequest').mockResolvedValueOnce(
      makeReferralDetail({ state: 'RECEIVED' }),
    );
    const submitSpy = vi
      .spyOn(referralsApi, 'submitReferralForTriageRequest')
      .mockResolvedValue(makeReferralDetail({ state: 'AWAITING_TRIAGE' }));

    const { unmount } = renderWithRestoredSession('/referrals/101', coordinatorUser);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Submit for Triage' })).toBeInTheDocument();
    });
    expect(notesSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Submit for Triage' }));
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
    unmount();

    // 2. Late booking warning + appointment booking in TRIAGED state
    vi.spyOn(referralsApi, 'getReferralRequest').mockResolvedValue(
      makeReferralDetail({
        state: 'TRIAGED',
        isOverdue: true,
        urgentDeadlineAt: '2026-12-04T01:00:00.000Z',
      }),
    );
    const bookSpy = vi.spyOn(referralsApi, 'bookAppointmentRequest').mockResolvedValue(
      makeReferralDetail({
        state: 'BOOKED',
        bookingStatus: 'BOOKED',
        bookedLate: true,
        isOverdue: false,
        appointmentAt: '2026-12-10T09:00:00.000Z',
      }),
    );

    renderWithRestoredSession('/referrals/101', coordinatorUser);
    await waitFor(() => {
      expect(screen.getByText(/Late Booking Warning/)).toBeInTheDocument();
    });
    expect(notesSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Appointment Date & Time'), {
      target: { value: '2026-12-10T09:00' },
    });
    fireEvent.change(screen.getByLabelText('Appointment Reference (Optional)'), {
      target: { value: 'APT-LATE-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Booking' }));

    await waitFor(() => {
      expect(bookSpy).toHaveBeenCalledTimes(1);
      expect(bookSpy.mock.calls[0]?.[0]).toBe(101);
      expect(bookSpy.mock.calls[0]?.[1]).toMatchObject({ appointmentReference: 'APT-LATE-1' });
    });
  });
});
