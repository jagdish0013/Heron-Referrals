import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import * as authApi from '../src/api/auth';
import * as healthApi from '../src/api/health';
import * as patientsApi from '../src/api/patients';
import * as referralsApi from '../src/api/referrals';
import * as usersApi from '../src/api/users';
import { AuthProvider } from '../src/context/AuthContext';
import { AppRouter } from '../src/routes/AppRouter';
import type { AuthUser } from '../src/types/auth';
import type { ReferralDetail } from '../src/types/referral';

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
    ],
    ...overrides,
  };
}

function renderAppAt(initialPath: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider skipInitialRefresh>
        <MemoryRouter initialEntries={[initialPath]}>
          <AppRouter />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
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

describe('Heron Referrals frontend Phase 1 & Phase 2', () => {
  it('renders system health dashboard on /health', async () => {
    vi.spyOn(healthApi, 'fetchLiveHealth').mockResolvedValue({
      status: 'ok',
      service: 'heron-referrals-api',
      instance: 'api-1',
      uptimeSeconds: 42.5,
      timestamp: '2026-12-04T06:30:00.000Z',
    });

    vi.spyOn(healthApi, 'fetchReadyHealth').mockResolvedValue({
      status: 'ready',
      service: 'heron-referrals-api',
      instance: 'api-1',
      timestamp: '2026-12-04T06:30:00.000Z',
      dependencies: {
        database: { status: 'up', latencyMs: 5 },
        redis: { status: 'up', latencyMs: 2 },
        minio: { status: 'up', latencyMs: 4 },
      },
    });

    renderAppAt('/health');

    expect(screen.getByText('Platform Architecture & System Health')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
      expect(screen.getByText('Redis')).toBeInTheDocument();
      expect(screen.getByText('MinIO')).toBeInTheDocument();
    });
  });

  it('redirects unauthenticated users from protected routes to /login', async () => {
    renderAppAt('/dashboard');

    await waitFor(() => {
      expect(screen.getByText('Sign in to Heron Referrals')).toBeInTheDocument();
    });
  });

  it('validates login form inputs and shows API errors on failed login', async () => {
    const loginSpy = vi
      .spyOn(authApi, 'loginRequest')
      .mockRejectedValue(new Error('Invalid organisation, email, or password'));

    renderAppAt('/login');

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Organisation identifier is required.');
    expect(loginSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Organisation Identifier'), {
      target: { value: 'heron-clinic' },
    });
    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'admin.heron.a@yopmail.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'WrongPass123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Invalid organisation, email, or password',
      );
    });
  });

  it('logs in successfully, displays role-based navigation, and logs out', async () => {
    vi.spyOn(authApi, 'loginRequest').mockResolvedValue({
      accessToken: 'jwt-token',
      expiresIn: '15m',
      user: createAuthUser(),
    });
    vi.spyOn(referralsApi, 'listAssigneesRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'listReferralsRequest').mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
    });
    const logoutSpy = vi.spyOn(authApi, 'logoutRequest').mockResolvedValue();

    renderAppAt('/login');

    fireEvent.change(screen.getByLabelText('Organisation Identifier'), {
      target: { value: 'heron-clinic' },
    });
    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'admin.heron.a@yopmail.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'HeronDemo!2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(
      () => {
        expect(screen.getByText('Welcome, Sarah Jenkins')).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    expect(screen.getByRole('link', { name: 'Users' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Sign in to Heron Referrals')).toBeInTheDocument();
    });
  });

  it('blocks Coordinator from Admin routes while allowing Admin access', async () => {
    const coordinatorUser = createAuthUser({
      id: 2,
      firstName: 'Priya',
      lastName: 'Patel',
      email: 'coordinator.heron.a@yopmail.com',
      role: 'COORDINATOR',
      permissions: ['PROFILE_READ', 'COORDINATOR_ACCESS'],
    });

    renderWithRestoredSession('/admin/users', coordinatorUser);

    await waitFor(() => {
      expect(screen.getByText('Access Denied')).toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
  });

  it('renders Admin Users page when signed in as ADMIN', async () => {
    vi.spyOn(usersApi, 'listUsersRequest').mockResolvedValue({
      data: [
        {
          id: 1,
          organisationId: 1,
          firstName: 'Sarah',
          lastName: 'Jenkins',
          email: 'admin.heron.a@yopmail.com',
          role: 'ADMIN',
          timezone: 'Australia/Sydney',
          isActive: true,
          lastLoginAt: null,
          createdAt: '2026-12-04T06:00:00.000Z',
          updatedAt: '2026-12-04T06:00:00.000Z',
        },
      ],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      },
    });

    renderWithRestoredSession('/admin/users', createAuthUser());

    await waitFor(() => {
      expect(screen.getByText('Organisation Users')).toBeInTheDocument();
      expect(screen.getByText('admin.heron.a@yopmail.com')).toBeInTheDocument();
    });
  });

  it('renders not-found page for unknown routes', () => {
    renderAppAt('/unknown-route');

    expect(screen.getByText('Page Not Found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Sign In' })).toHaveAttribute('href', '/login');
  });

  it('blocks Clinician from Coordinator/Admin referral and patient routes', async () => {
    const clinicianUser = createAuthUser({
      id: 3,
      firstName: 'Marcus',
      lastName: 'Chen',
      email: 'clinician.heron.a@yopmail.com',
      role: 'CLINICIAN',
      permissions: ['PROFILE_READ', 'CLINICIAN_ACCESS', 'TRIAGE_NOTES_ACCESS'],
    });

    renderWithRestoredSession('/referrals', clinicianUser);

    await waitFor(() => {
      expect(screen.getByText('Access Denied')).toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'Referrals' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Patients' })).not.toBeInTheDocument();
  });

  it('renders Patients page, searches, and creates a patient', async () => {
    const coordinatorUser = createAuthUser({
      role: 'COORDINATOR',
      permissions: [
        'PROFILE_READ',
        'COORDINATOR_ACCESS',
        'PATIENTS_VIEW',
        'PATIENTS_MANAGE',
        'REFERRALS_INTAKE_VIEW',
        'REFERRALS_INTAKE_MANAGE',
      ],
    });

    const listSpy = vi.spyOn(patientsApi, 'listPatientsRequest').mockResolvedValue({
      data: [
        {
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
      ],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    const createSpy = vi.spyOn(patientsApi, 'createPatientRequest').mockResolvedValue({
      id: 202,
      organisationId: 1,
      fullName: 'Clara Vance',
      normalizedFullName: 'clara vance',
      dateOfBirth: '1984-07-22',
      mrn: null,
      createdByUserId: 1,
      updatedByUserId: 1,
      createdAt: '2026-12-04T06:00:00.000Z',
      updatedAt: '2026-12-04T06:00:00.000Z',
    });

    renderWithRestoredSession('/patients', coordinatorUser);

    await waitFor(() => {
      expect(screen.getByText('Ada Testwell')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Search patients'), { target: { value: 'Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ search: 'Ada' }));
    });

    fireEvent.click(screen.getByRole('button', { name: 'Add Patient' }));
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Clara Vance' } });
    fireEvent.change(screen.getByLabelText('Date of Birth'), { target: { value: '1984-07-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Patient' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(createSpy.mock.calls[0]?.[0]).toEqual({
        fullName: 'Clara Vance',
        dateOfBirth: '1984-07-22',
        mrn: null,
      });
    });
  });

  it('renders Referrals page and validates PDF upload file type', async () => {
    const coordinatorUser = createAuthUser({
      role: 'COORDINATOR',
      permissions: [
        'PROFILE_READ',
        'COORDINATOR_ACCESS',
        'PATIENTS_VIEW',
        'PATIENTS_MANAGE',
        'REFERRALS_INTAKE_VIEW',
        'REFERRALS_INTAKE_MANAGE',
      ],
    });

    vi.spyOn(referralsApi, 'listAssigneesRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'listReferralsRequest').mockResolvedValue({
      data: [
        {
          id: 101,
          organisationId: 1,
          referenceNumber: 'REF-100001',
          version: 1,
          patientId: null,
          patient: null,
          originalFilename: 'ada-cardiology.pdf',
          fileSize: 4096,
          mimeType: 'application/pdf',
          receivedAt: '2026-12-04T06:00:00.000Z',
          state: 'RECEIVED',
          processingStatus: 'COMPLETED',
          processingError: null,
          patientMatchStatus: 'MATCH_FOUND',
          extractedPatientName: 'Ada Testwell',
          mrn: 'HR-204811',
          referringPractice: 'Riverside Medical',
          referringDoctor: 'Dr Hannah Cole',
          urgency: 'Urgent',
          specialty: 'Cardiology',
          assignedClinicians: [],
          triagePriority: null,
          requiredAcceptanceCount: 0,
          currentAcceptanceCount: 0,
          submittedAt: null,
          urgentDeadlineHours: null,
          urgentDeadlineAt: null,
          urgentDeadlineTimezone: null,
          isOverdue: false,
          bookingStatus: null,
          appointmentAt: null,
          bookedLate: null,
          createdAt: '2026-12-04T06:00:00.000Z',
          updatedAt: '2026-12-04T06:00:00.000Z',
        },
      ],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    const uploadSpy = vi.spyOn(referralsApi, 'uploadReferralRequest').mockResolvedValue({
      id: 102,
      state: 'RECEIVED',
      processingStatus: 'PENDING',
      receivedAt: '2026-12-04T06:10:00.000Z',
      originalFilename: 'new-referral.pdf',
      fileSize: 1024,
    });

    renderWithRestoredSession('/referrals', coordinatorUser);

    await waitFor(() => {
      expect(screen.getByText('ada-cardiology.pdf')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Upload Referral' }));

    const fileInput = screen.getByLabelText('Referral PDF file');
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Only PDF files are supported.');
    expect(uploadSpy).not.toHaveBeenCalled();

    const goodPdf = new File(['%PDF-1.4\n%%EOF'], 'new-referral.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [goodPdf] } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Referral' }));

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Referral uploaded successfully/)).toBeInTheDocument();
    });
  });

  it('displays extraction confidence, saves manual corrections, and confirms patient match on ReferralDetailPage', async () => {
    const coordinatorUser = createAuthUser({
      role: 'COORDINATOR',
      permissions: [
        'PROFILE_READ',
        'COORDINATOR_ACCESS',
        'PATIENTS_VIEW',
        'PATIENTS_MANAGE',
        'REFERRALS_INTAKE_VIEW',
        'REFERRALS_INTAKE_MANAGE',
      ],
    });

    const detailFixture: ReferralDetail = {
      id: 101,
      organisationId: 1,
      referenceNumber: 'REF-100001',
      version: 1,
      patientId: null,
      patient: null,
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
      suggestedPatients: [
        {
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
      ],
      extraction: {
        rawTextLength: 320,
        extractedFields: {
          patientName: { value: 'TESTWELL, Ada', confidence: 0.93, status: 'EXTRACTED' },
          dateOfBirth: { value: '1958-03-14', confidence: 0.95, status: 'EXTRACTED' },
          mrn: { value: 'HR-204811', confidence: 0.97, status: 'EXTRACTED' },
          referringPractice: { value: 'Riverside Medical', confidence: 0.9, status: 'EXTRACTED' },
          referringDoctor: { value: 'Dr Hannah Cole', confidence: 0.9, status: 'EXTRACTED' },
          letterDate: { value: '2026-12-01', confidence: 0.94, status: 'EXTRACTED' },
          urgency: { value: 'Urgent', confidence: 0.72, status: 'EXTRACTED' },
          specialty: { value: null, confidence: 0, status: 'MISSING' },
        },
        manualCorrections: null,
        correctedByUserId: null,
        correctedAt: null,
      },
      submittedByUserId: null,
      submittedAt: null,
      referringPractice: 'Riverside Medical',
      referringDoctor: 'Dr Hannah Cole',
      letterDate: '2026-12-01',
      urgency: 'Urgent',
      specialty: null,
      assignedClinicians: [],
      currentTriageCycle: 0,
      appliedTriageRuleId: null,
      triagePriority: null,
      requiredAcceptanceCount: 0,
      currentAcceptanceCount: 0,
      onHoldReason: null,
      rejectionReason: null,
      urgentDeadlineHours: null,
      urgentDeadlineAt: null,
      urgentDeadlineTimezone: null,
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
    };

    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-pdf'),
      revokeObjectURL: vi.fn(),
    });

    vi.spyOn(referralsApi, 'getReferralRequest').mockResolvedValue(detailFixture);
    vi.spyOn(referralsApi, 'getReferralPresenceRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'getTriageDetailsRequest').mockResolvedValue({
      referralId: 101,
      state: 'RECEIVED',
      currentTriageCycle: 0,
      triagePriority: null,
      requiredAcceptanceCount: 0,
      currentAcceptanceCount: 0,
      submittedByUserId: null,
      submittedAt: null,
      onHoldReason: null,
      rejectionReason: null,
      evaluation: null,
      assignments: [],
      decisions: [],
      canCurrentUserTriage: false,
    });
    vi.spyOn(referralsApi, 'listBookingsRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'listWorkflowHistoryRequest').mockResolvedValue([]);
    vi.spyOn(referralsApi, 'fetchReferralLetterBlob').mockResolvedValue(
      new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    );
    const baseExtraction = detailFixture.extraction;
    if (!baseExtraction) {
      throw new Error('Expected extraction fixture');
    }

    const correctionSpy = vi.spyOn(referralsApi, 'updateExtractedDataRequest').mockResolvedValue({
      ...detailFixture,
      extraction: {
        ...baseExtraction,
        manualCorrections: { patientName: 'Ada Testwell' },
      },
    });
    const confirmSpy = vi.spyOn(referralsApi, 'confirmSuggestedPatientRequest').mockResolvedValue({
      ...detailFixture,
      patientId: 201,
      patient: detailFixture.suggestedPatients[0] ?? null,
    });

    renderWithRestoredSession('/referrals/101', coordinatorUser);

    await waitFor(() => {
      expect(screen.getByText('Processing: COMPLETED')).toBeInTheDocument();
      expect(screen.getByText('High (0.97)')).toBeInTheDocument();
      expect(screen.getByText('Medium (0.72)')).toBeInTheDocument();
      expect(screen.getByText('Missing (0.00)')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Patient Name'), {
      target: { value: 'Ada Testwell' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Corrections' }));

    await waitFor(() => {
      expect(correctionSpy).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Patient' }));
    expect(screen.getByRole('dialog', { name: 'Confirm patient link' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Link' }));

    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledWith(101, 201, 1);
    });
  });
});
