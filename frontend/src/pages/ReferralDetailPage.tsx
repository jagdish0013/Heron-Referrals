import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { extractApiErrorMessage, parseVersionConflictError } from '../api/client';
import { listPatientsRequest } from '../api/patients';
import {
  bookAppointmentRequest,
  confirmSuggestedPatientRequest,
  createAndLinkPatientRequest,
  createTriageNoteRequest,
  getReferralRequest,
  getTriageDetailsRequest,
  listBookingsRequest,
  listTriageNotesRequest,
  listWorkflowHistoryRequest,
  markReferralSeenRequest,
  reassignTriageRequest,
  selectExistingPatientRequest,
  submitReferralForTriageRequest,
  updateExtractedDataRequest,
} from '../api/referrals';
import { listUsersRequest } from '../api/users';
import { ConfidenceBadge } from '../components/ConfidenceBadge';
import { MarkSeenCard } from '../components/MarkSeenCard';
import { PdfLetterViewer } from '../components/PdfLetterViewer';
import { PresenceBanner } from '../components/PresenceBanner';
import { TriageNotesCard } from '../components/TriageNotesCard';
import { VersionConflictAlert } from '../components/VersionConflictAlert';
import { useAuth } from '../context/AuthContext';
import { useReferralPresence } from '../context/RealtimeContext';
import type {
  ExtractedField,
  ManualCorrections,
  PatientRecord,
  ReferralDetail,
  ReferralSpecialty,
  UrgencyLevel,
} from '../types/referral';
import { SPECIALTY_OPTIONS, URGENCY_OPTIONS } from '../utils/referralConstants';

function parseRouteId(rawId: string | undefined): number | null {
  if (!rawId) {
    return null;
  }
  const parsed = Number(rawId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

interface CorrectionFormState {
  patientName: string;
  dateOfBirth: string;
  mrn: string;
  referringPractice: string;
  referringDoctor: string;
  letterDate: string;
  urgency: UrgencyLevel | '';
  specialty: ReferralSpecialty | '';
}

function buildCorrectionInitialState(referral: ReferralDetail): CorrectionFormState {
  const fields = referral.extraction?.extractedFields;
  const corrections = referral.extraction?.manualCorrections;
  return {
    patientName: corrections?.patientName ?? fields?.patientName.value ?? '',
    dateOfBirth: corrections?.dateOfBirth ?? fields?.dateOfBirth.value ?? '',
    mrn: corrections?.mrn !== undefined ? (corrections.mrn ?? '') : (fields?.mrn.value ?? ''),
    referringPractice: corrections?.referringPractice ?? fields?.referringPractice.value ?? '',
    referringDoctor: corrections?.referringDoctor ?? fields?.referringDoctor.value ?? '',
    letterDate: corrections?.letterDate ?? fields?.letterDate.value ?? '',
    urgency: corrections?.urgency ?? fields?.urgency.value ?? '',
    specialty: corrections?.specialty ?? fields?.specialty.value ?? '',
  };
}

export function ReferralDetailPage() {
  const { id } = useParams<{ id: string }>();
  const referralId = parseRouteId(id);
  const location = useLocation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const viewers = useReferralPresence(referralId ?? undefined);

  const canManageIntake = user?.role === 'ADMIN' || user?.role === 'COORDINATOR';
  const canAccessNotes = user?.role === 'ADMIN' || user?.role === 'CLINICIAN';
  const canBook = user?.role === 'ADMIN' || user?.role === 'COORDINATOR';
  const canMarkSeen = user?.role === 'ADMIN' || user?.role === 'CLINICIAN';

  const returnTo =
    (location.state as { returnTo?: string } | null)?.returnTo ??
    (user?.role === 'CLINICIAN' ? '/dashboard' : '/referrals');

  const [versionConflict, setVersionConflict] = useState<string | null>(null);

  const [correctionForm, setCorrectionForm] = useState<CorrectionFormState | null>(null);
  const [correctionMessage, setCorrectionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [pendingConfirmPatient, setPendingConfirmPatient] = useState<{
    mode: 'confirm' | 'select';
    patient: PatientRecord;
  } | null>(null);

  const [showSearchExisting, setShowSearchExisting] = useState(false);
  const [patientSearchInput, setPatientSearchInput] = useState('');
  const [appliedPatientSearch, setAppliedPatientSearch] = useState('');

  const [showCreatePatient, setShowCreatePatient] = useState(false);
  const [newPatientName, setNewPatientName] = useState('');
  const [newPatientDob, setNewPatientDob] = useState('');
  const [newPatientMrn, setNewPatientMrn] = useState('');
  const [matchError, setMatchError] = useState<string | null>(null);

  const [submitError, setSubmitError] = useState<string | null>(null);

  const [reassignFromUserId, setReassignFromUserId] = useState('');
  const [reassignToUserId, setReassignToUserId] = useState('');
  const [reassignError, setReassignError] = useState<string | null>(null);

  const [appointmentAt, setAppointmentAt] = useState('');
  const [appointmentReference, setAppointmentReference] = useState('');
  const [bookingError, setBookingError] = useState<string | null>(null);

  const [seenReference, setSeenReference] = useState('');
  const [seenError, setSeenError] = useState<string | null>(null);

  const [noteContent, setNoteContent] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  const referralQuery = useQuery({
    queryKey: ['referral', referralId],
    queryFn: () => getReferralRequest(referralId ?? 0),
    enabled: Boolean(referralId),
    refetchInterval: (query) => {
      const status = query.state.data?.processingStatus;
      return status === 'PENDING' || status === 'PROCESSING' ? 3000 : false;
    },
  });

  const referral = referralQuery.data;

  const triageQuery = useQuery({
    queryKey: ['triage', referralId],
    queryFn: () => getTriageDetailsRequest(referralId ?? 0),
    enabled: Boolean(referralId && referral && referral.currentTriageCycle > 0),
  });

  const notesQuery = useQuery({
    queryKey: ['triage-notes', referralId],
    queryFn: () => listTriageNotesRequest(referralId ?? 0),
    enabled: Boolean(referralId && referral && canAccessNotes),
  });

  const bookingsQuery = useQuery({
    queryKey: ['referral-bookings', referralId],
    queryFn: () => listBookingsRequest(referralId ?? 0),
    enabled: Boolean(
      referralId && referral && (referral.state === 'BOOKED' || referral.state === 'SEEN'),
    ),
  });

  const historyQuery = useQuery({
    queryKey: ['referral-history', referralId],
    queryFn: () => listWorkflowHistoryRequest(referralId ?? 0),
    enabled: Boolean(referralId && referral),
  });

  const orgUsersQuery = useQuery({
    queryKey: ['users', 'reassign-candidates'],
    queryFn: () => listUsersRequest({ page: 1, limit: 100, isActive: 'true' }),
    enabled: user?.role === 'ADMIN' && referral?.state === 'AWAITING_TRIAGE',
  });

  useEffect(() => {
    if (referral) {
      setCorrectionForm(buildCorrectionInitialState(referral));
      setNewPatientName(
        referral.extraction?.manualCorrections?.patientName ??
          referral.extraction?.extractedFields.patientName.value ??
          '',
      );
      setNewPatientDob(
        referral.extraction?.manualCorrections?.dateOfBirth ??
          referral.extraction?.extractedFields.dateOfBirth.value ??
          '',
      );
      setNewPatientMrn(
        referral.extraction?.manualCorrections?.mrn ??
          referral.extraction?.extractedFields.mrn.value ??
          '',
      );
      if (referral.appointmentReference) {
        setSeenReference(referral.appointmentReference);
      }
    }
  }, [referral]);

  const searchPatientsQuery = useQuery({
    queryKey: ['patients', 'match-search', appliedPatientSearch],
    queryFn: () => listPatientsRequest({ page: 1, limit: 8, search: appliedPatientSearch }),
    enabled: showSearchExisting && canManageIntake,
  });

  const refreshAllQueries = async (updated?: ReferralDetail): Promise<void> => {
    if (updated) {
      queryClient.setQueryData(['referral', referralId], updated);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['referral', referralId] }),
      queryClient.invalidateQueries({ queryKey: ['referrals'] }),
      queryClient.invalidateQueries({ queryKey: ['triage', referralId] }),
      queryClient.invalidateQueries({ queryKey: ['referral-bookings', referralId] }),
      queryClient.invalidateQueries({ queryKey: ['referral-history', referralId] }),
      ...(canAccessNotes
        ? [queryClient.invalidateQueries({ queryKey: ['triage-notes', referralId] })]
        : []),
    ]);
  };

  const handleMutationError = (
    error: unknown,
    fallback: string,
    onNonConflict: (msg: string) => void,
  ): void => {
    const conflict = parseVersionConflictError(error);
    if (conflict.isConflict) {
      setVersionConflict(conflict.message);
      setPendingConfirmPatient(null);
      return;
    }
    onNonConflict(extractApiErrorMessage(error, fallback));
  };

  const correctionMutation = useMutation({
    mutationFn: (payload: ManualCorrections) =>
      updateExtractedDataRequest(referralId ?? 0, {
        ...payload,
        expectedVersion: referral?.version,
      }),
    onSuccess: async (updated) => {
      setVersionConflict(null);
      await refreshAllQueries(updated);
      setCorrectionMessage({ type: 'success', text: 'Manual corrections saved.' });
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to save manual corrections.', (msg) => {
        setCorrectionMessage({ type: 'error', text: msg });
      });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: (patientId: number) =>
      confirmSuggestedPatientRequest(referralId ?? 0, patientId, referral?.version),
    onSuccess: async (updated) => {
      setVersionConflict(null);
      await refreshAllQueries(updated);
      setPendingConfirmPatient(null);
      setMatchError(null);
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to confirm suggested patient.', setMatchError);
    },
  });

  const selectMutation = useMutation({
    mutationFn: (patientId: number) =>
      selectExistingPatientRequest(referralId ?? 0, patientId, referral?.version),
    onSuccess: async (updated) => {
      setVersionConflict(null);
      await refreshAllQueries(updated);
      setPendingConfirmPatient(null);
      setShowSearchExisting(false);
      setMatchError(null);
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to link selected patient.', setMatchError);
    },
  });

  const createPatientMutation = useMutation({
    mutationFn: () =>
      createAndLinkPatientRequest(referralId ?? 0, {
        fullName: newPatientName.trim(),
        dateOfBirth: newPatientDob,
        mrn: newPatientMrn.trim() ? newPatientMrn.trim() : null,
        expectedVersion: referral?.version,
      }),
    onSuccess: async (result) => {
      setVersionConflict(null);
      await refreshAllQueries(result.referral);
      await queryClient.invalidateQueries({ queryKey: ['patients'] });
      setShowCreatePatient(false);
      setMatchError(null);
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to create and link patient.', setMatchError);
    },
  });

  const submitForTriageMutation = useMutation({
    mutationFn: () => submitReferralForTriageRequest(referralId ?? 0, referral?.version),
    onSuccess: async (updated) => {
      setSubmitError(null);
      setVersionConflict(null);
      await refreshAllQueries(updated);
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to submit referral for triage.', setSubmitError);
    },
  });

  const reassignMutation = useMutation({
    mutationFn: (payload: { fromUserId?: number; toUserId: number }) =>
      reassignTriageRequest(referralId ?? 0, {
        ...payload,
        expectedVersion: referral?.version,
      }),
    onSuccess: async () => {
      setReassignError(null);
      setVersionConflict(null);
      setReassignFromUserId('');
      setReassignToUserId('');
      await refreshAllQueries();
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to reassign triage.', setReassignError);
    },
  });

  const bookMutation = useMutation({
    mutationFn: (payload: { appointmentAt: string; appointmentReference?: string }) =>
      bookAppointmentRequest(referralId ?? 0, {
        ...payload,
        expectedVersion: referral?.version,
      }),
    onSuccess: async (updated) => {
      setBookingError(null);
      setVersionConflict(null);
      setAppointmentAt('');
      setAppointmentReference('');
      await refreshAllQueries(updated);
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to book appointment.', setBookingError);
    },
  });

  const seenMutation = useMutation({
    mutationFn: (ref: string) => markReferralSeenRequest(referralId ?? 0, ref, referral?.version),
    onSuccess: async (updated) => {
      setSeenError(null);
      setVersionConflict(null);
      await refreshAllQueries(updated);
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to mark referral as Seen.', setSeenError);
    },
  });

  const noteMutation = useMutation({
    mutationFn: (content: string) => createTriageNoteRequest(referralId ?? 0, content),
    onSuccess: async () => {
      setNoteContent('');
      setNoteError(null);
      await queryClient.invalidateQueries({ queryKey: ['triage-notes', referralId] });
    },
    onError: (error) => {
      setNoteError(extractApiErrorMessage(error, 'Failed to save triage note.'));
    },
  });

  const handleSaveCorrections = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!correctionForm) {
      return;
    }

    const payload: ManualCorrections = {};
    if (correctionForm.patientName.trim()) {
      payload.patientName = correctionForm.patientName.trim();
    }
    if (correctionForm.dateOfBirth.trim()) {
      payload.dateOfBirth = correctionForm.dateOfBirth.trim();
    }
    if (correctionForm.mrn.trim()) {
      payload.mrn = correctionForm.mrn.trim();
    } else if (
      referral?.extraction?.extractedFields.mrn.value ||
      referral?.extraction?.manualCorrections?.mrn
    ) {
      payload.mrn = null;
    }
    if (correctionForm.referringPractice.trim()) {
      payload.referringPractice = correctionForm.referringPractice.trim();
    }
    if (correctionForm.referringDoctor.trim()) {
      payload.referringDoctor = correctionForm.referringDoctor.trim();
    }
    if (correctionForm.letterDate.trim()) {
      payload.letterDate = correctionForm.letterDate.trim();
    }
    if (correctionForm.urgency) {
      payload.urgency = correctionForm.urgency;
    }
    if (correctionForm.specialty) {
      payload.specialty = correctionForm.specialty;
    }

    if (Object.keys(payload).length === 0) {
      setCorrectionMessage({ type: 'error', text: 'Enter at least one field to save.' });
      return;
    }

    setCorrectionMessage(null);
    correctionMutation.mutate(payload);
  };

  if (!referralId) {
    return (
      <section className="not-found">
        <h1>Invalid Referral ID</h1>
        <p className="error-text">The requested referral ID is not a valid numeric identifier.</p>
        <Link to={returnTo} className="back-link">
          Back to Referrals
        </Link>
      </section>
    );
  }

  if (referralQuery.isLoading) {
    return <p className="muted">Loading referral details...</p>;
  }

  if (referralQuery.isError || !referral) {
    return (
      <section className="not-found">
        <h1>Referral Unavailable</h1>
        <p className="error-text">
          {extractApiErrorMessage(referralQuery.error, 'Referral could not be loaded.')}
        </p>
        <Link to={returnTo} className="back-link">
          Back to Referrals
        </Link>
      </section>
    );
  }

  const fields = referral.extraction?.extractedFields;
  const corrections = referral.extraction?.manualCorrections;
  const isEditable = referral.state === 'RECEIVED' || referral.state === 'ON_HOLD';
  const effectivePatientName = corrections?.patientName ?? fields?.patientName.value ?? null;
  const effectiveDob = corrections?.dateOfBirth ?? fields?.dateOfBirth.value ?? null;
  const effectiveUrgency =
    referral.urgency ?? corrections?.urgency ?? fields?.urgency.value ?? null;
  const effectiveSpecialty =
    referral.specialty ?? corrections?.specialty ?? fields?.specialty.value ?? null;

  const canSubmitForTriage =
    canManageIntake &&
    isEditable &&
    Boolean(referral.patientId) &&
    Boolean(effectivePatientName && effectiveDob && effectiveUrgency && effectiveSpecialty);

  const selectedAppointmentLate =
    Boolean(appointmentAt && referral.urgentDeadlineAt) &&
    new Date(appointmentAt).getTime() > new Date(referral.urgentDeadlineAt ?? 0).getTime();

  const renderFieldRow = (
    label: string,
    field: ExtractedField | undefined,
    manualValue: string | null | undefined,
  ) => (
    <tr key={label}>
      <td>
        <strong>{label}</strong>
      </td>
      <td>{field?.value ?? '—'}</td>
      <td>
        {field ? (
          <ConfidenceBadge confidence={field.confidence} status={field.status} />
        ) : (
          <span className="muted">Pending</span>
        )}
      </td>
      <td>{manualValue !== undefined ? (manualValue ?? 'Cleared') : '—'}</td>
    </tr>
  );

  return (
    <section className="page-section">
      <div className="dashboard-header">
        <div>
          <Link to={returnTo} className="back-link">
            ← Back to Referrals
          </Link>
          <h1>
            Referral {referral.referenceNumber || referral.originalFilename} —{' '}
            {referral.originalFilename}
          </h1>
          <p className="subtitle">
            ID: {referral.id} · Version {referral.version}
          </p>
        </div>
        <div className="badge-group">
          <span className="role-pill">State: {referral.state}</span>
          {referral.triagePriority ? (
            <span className="role-pill">Priority: {referral.triagePriority}</span>
          ) : null}
          {referral.isOverdue ? <span className="status-pill status-down">OVERDUE</span> : null}
          <span
            className={`status-pill ${
              referral.processingStatus === 'COMPLETED'
                ? 'status-up'
                : referral.processingStatus === 'FAILED'
                  ? 'status-down'
                  : 'status-pending'
            }`}
          >
            Processing: {referral.processingStatus}
          </span>
        </div>
      </div>

      <PresenceBanner viewers={viewers} currentUserId={user?.id} />

      <VersionConflictAlert
        message={versionConflict}
        isReloading={referralQuery.isFetching}
        onReload={() => {
          setVersionConflict(null);
          void refreshAllQueries();
        }}
      />

      {referral.state === 'ON_HOLD' && referral.onHoldReason ? (
        <div className="form-alert section-gap" role="status">
          <strong>On Hold — Additional Information Requested:</strong> {referral.onHoldReason}
        </div>
      ) : null}

      {referral.state === 'REJECTED' && referral.rejectionReason ? (
        <div className="form-alert section-gap" role="status">
          <strong>Referral Rejected (Final):</strong> {referral.rejectionReason}
        </div>
      ) : null}

      {canManageIntake && isEditable ? (
        <div className="summary-card section-gap">
          <div className="panel-header">
            <div>
              <h2>
                {referral.state === 'ON_HOLD'
                  ? 'Resubmit Referral for Triage'
                  : 'Submit Referral for Triage'}
              </h2>
              <p className="subtitle">
                {canSubmitForTriage
                  ? 'Patient linked and reviewed fields are valid. Submitting evaluates enabled triage rules.'
                  : 'Link a patient and ensure Patient Name, DOB, Urgency, and Specialty are populated before submitting.'}
              </p>
            </div>
            <button
              type="button"
              className="primary-button"
              disabled={!canSubmitForTriage || submitForTriageMutation.isPending}
              onClick={() => {
                submitForTriageMutation.mutate();
              }}
            >
              {submitForTriageMutation.isPending
                ? 'Submitting...'
                : referral.state === 'ON_HOLD'
                  ? 'Resubmit for Triage'
                  : 'Submit for Triage'}
            </button>
          </div>
          {submitError ? (
            <div className="form-alert" role="alert">
              {submitError}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="two-column-grid section-gap">
        <div className="summary-card">
          <h2>A. Referral Information</h2>
          <dl className="meta-list">
            <div>
              <dt>Referral Reference</dt>
              <dd>{referral.referenceNumber || `#${String(referral.id)}`}</dd>
            </div>
            <div>
              <dt>Current Status</dt>
              <dd>{referral.state}</dd>
            </div>
            <div>
              <dt>Urgency</dt>
              <dd>{effectiveUrgency ?? '—'}</dd>
            </div>
            <div>
              <dt>Specialty</dt>
              <dd>{effectiveSpecialty ?? '—'}</dd>
            </div>
            <div>
              <dt>Referring Practice</dt>
              <dd>{referral.referringPractice ?? fields?.referringPractice.value ?? '—'}</dd>
            </div>
            <div>
              <dt>Referring Doctor</dt>
              <dd>{referral.referringDoctor ?? fields?.referringDoctor.value ?? '—'}</dd>
            </div>
            <div>
              <dt>Letter Date</dt>
              <dd>{referral.letterDate ?? fields?.letterDate.value ?? '—'}</dd>
            </div>
            <div>
              <dt>Received Timestamp</dt>
              <dd>{new Date(referral.receivedAt).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Last Updated</dt>
              <dd>{new Date(referral.updatedAt).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Original Filename &amp; Size</dt>
              <dd>
                {referral.originalFilename} ({Math.max(1, Math.round(referral.fileSize / 1024))} KB)
              </dd>
            </div>
            <div>
              <dt>Processing Attempts</dt>
              <dd>{referral.processingAttempts}</dd>
            </div>
            {referral.urgentDeadlineAt ? (
              <div>
                <dt>Booking Deadline ({referral.urgentDeadlineHours}h)</dt>
                <dd>
                  {new Date(referral.urgentDeadlineAt).toLocaleString()} (
                  {referral.urgentDeadlineTimezone}){' '}
                  {referral.isOverdue ? '— OVERDUE' : referral.bookedLate ? '— BOOKED LATE' : ''}
                </dd>
              </div>
            ) : null}
            {referral.appointmentAt ? (
              <div>
                <dt>Scheduled Appointment</dt>
                <dd>
                  {new Date(referral.appointmentAt).toLocaleString()}
                  {referral.bookedLate ? ' (Late Booking)' : ''}
                </dd>
              </div>
            ) : null}
            {referral.seenAt ? (
              <div>
                <dt>Seen At</dt>
                <dd>
                  {new Date(referral.seenAt).toLocaleString()} (Ref: {referral.appointmentReference}
                  )
                </dd>
              </div>
            ) : null}
          </dl>
          {referral.processingError ? (
            <div className="form-alert">{referral.processingError}</div>
          ) : null}
        </div>

        <PdfLetterViewer
          referralId={referral.id}
          filename={referral.originalFilename}
          title="C. Referral Letter (PDF)"
        />
      </div>

      <div className="summary-card section-gap">
        <h2>B. Patient Information &amp; Matching</h2>
        {matchError ? (
          <div className="form-alert" role="alert">
            {matchError}
          </div>
        ) : null}

        {referral.patient ? (
          <dl className="meta-list">
            <div>
              <dt>Linked Patient</dt>
              <dd>{referral.patient.fullName}</dd>
            </div>
            <div>
              <dt>Date of Birth</dt>
              <dd>{referral.patient.dateOfBirth}</dd>
            </div>
            <div>
              <dt>MRN</dt>
              <dd>{referral.patient.mrn ?? 'None'}</dd>
            </div>
          </dl>
        ) : (
          <p className="muted">
            Match Status: <strong>{referral.patientMatchStatus ?? 'PENDING'}</strong> | Matching
            Reason: <strong>{referral.patientMatchReason ?? 'NONE'}</strong>
          </p>
        )}

        {pendingConfirmPatient ? (
          <div className="confirm-box" role="dialog" aria-label="Confirm patient link">
            <p>
              Confirm linking <strong>{pendingConfirmPatient.patient.fullName}</strong> (DOB:{' '}
              {pendingConfirmPatient.patient.dateOfBirth}, MRN:{' '}
              {pendingConfirmPatient.patient.mrn ?? 'None'}) to this referral?
            </p>
            <div className="actions-cell">
              <button
                type="button"
                className="primary-button"
                disabled={confirmMutation.isPending || selectMutation.isPending}
                onClick={() => {
                  if (pendingConfirmPatient.mode === 'confirm') {
                    confirmMutation.mutate(pendingConfirmPatient.patient.id);
                  } else {
                    selectMutation.mutate(pendingConfirmPatient.patient.id);
                  }
                }}
              >
                Confirm Link
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setPendingConfirmPatient(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {canManageIntake && referral.suggestedPatients.length > 0 && !referral.patient ? (
          <div className="suggested-list">
            <h3>Suggested Existing Patients</h3>
            {referral.suggestedPatients.map((candidate) => (
              <div key={candidate.id} className="candidate-row">
                <div>
                  <strong>{candidate.fullName}</strong> — DOB: {candidate.dateOfBirth} — MRN:{' '}
                  {candidate.mrn ?? 'None'}
                </div>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    setPendingConfirmPatient({ mode: 'confirm', patient: candidate });
                  }}
                >
                  Confirm Patient
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {canManageIntake && isEditable ? (
          <div className="actions-cell section-gap-sm">
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setShowSearchExisting((prev) => !prev);
                setShowCreatePatient(false);
              }}
            >
              {showSearchExisting ? 'Hide Patient Search' : 'Search Existing Patients'}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setShowCreatePatient((prev) => !prev);
                setShowSearchExisting(false);
              }}
            >
              {showCreatePatient ? 'Hide New Patient Form' : 'Create New Patient'}
            </button>
          </div>
        ) : null}

        {showSearchExisting && canManageIntake ? (
          <div className="subpanel">
            <form
              className="toolbar"
              onSubmit={(event) => {
                event.preventDefault();
                setAppliedPatientSearch(patientSearchInput.trim());
              }}
            >
              <input
                type="search"
                placeholder="Search organisation patients by name or MRN..."
                value={patientSearchInput}
                onChange={(event) => {
                  setPatientSearchInput(event.target.value);
                }}
              />
              <button type="submit" className="secondary-button">
                Search
              </button>
            </form>
            {searchPatientsQuery.isLoading ? (
              <p className="muted">Searching patients...</p>
            ) : (
              <div className="suggested-list">
                {(searchPatientsQuery.data?.data ?? []).map((candidate) => (
                  <div key={candidate.id} className="candidate-row">
                    <div>
                      <strong>{candidate.fullName}</strong> — DOB: {candidate.dateOfBirth} — MRN:{' '}
                      {candidate.mrn ?? 'None'}
                    </div>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        setPendingConfirmPatient({ mode: 'select', patient: candidate });
                      }}
                    >
                      Select Patient
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {showCreatePatient && canManageIntake ? (
          <form
            className="grid-form subpanel"
            onSubmit={(event) => {
              event.preventDefault();
              if (!newPatientName.trim() || !newPatientDob) {
                setMatchError('Full name and date of birth are required to create a patient.');
                return;
              }
              setMatchError(null);
              createPatientMutation.mutate();
            }}
          >
            <div className="form-field">
              <label htmlFor="new-patient-name">Full Name</label>
              <input
                id="new-patient-name"
                type="text"
                value={newPatientName}
                onChange={(event) => {
                  setNewPatientName(event.target.value);
                }}
              />
            </div>
            <div className="form-field">
              <label htmlFor="new-patient-dob">Date of Birth</label>
              <input
                id="new-patient-dob"
                type="date"
                value={newPatientDob}
                onChange={(event) => {
                  setNewPatientDob(event.target.value);
                }}
              />
            </div>
            <div className="form-field">
              <label htmlFor="new-patient-mrn">MRN (Optional)</label>
              <input
                id="new-patient-mrn"
                type="text"
                value={newPatientMrn}
                onChange={(event) => {
                  setNewPatientMrn(event.target.value);
                }}
              />
            </div>
            <div className="full-span">
              <button
                type="submit"
                className="primary-button"
                disabled={createPatientMutation.isPending}
              >
                {createPatientMutation.isPending
                  ? 'Creating & Linking...'
                  : 'Create & Link Patient'}
              </button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="summary-card section-gap">
        <h2>D. Extracted Information &amp; Confidence</h2>
        {fields ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Extracted Value</th>
                  <th>Extraction Confidence</th>
                  <th>Manual Correction</th>
                </tr>
              </thead>
              <tbody>
                {renderFieldRow('Patient Name', fields.patientName, corrections?.patientName)}
                {renderFieldRow('Date of Birth', fields.dateOfBirth, corrections?.dateOfBirth)}
                {renderFieldRow('MRN', fields.mrn, corrections?.mrn)}
                {renderFieldRow(
                  'Referring Practice',
                  fields.referringPractice,
                  corrections?.referringPractice,
                )}
                {renderFieldRow(
                  'Referring Doctor',
                  fields.referringDoctor,
                  corrections?.referringDoctor,
                )}
                {renderFieldRow('Letter Date', fields.letterDate, corrections?.letterDate)}
                {renderFieldRow('Urgency', fields.urgency, corrections?.urgency)}
                {renderFieldRow('Specialty', fields.specialty, corrections?.specialty)}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">
            {referral.processingStatus === 'FAILED'
              ? 'Extraction failed; you can enter values manually below.'
              : 'Extraction is queued or running. Status refreshes automatically.'}
          </p>
        )}

        {canManageIntake && correctionForm && isEditable ? (
          <div className="subpanel">
            <h3>Review &amp; Correct Extracted Values</h3>
            <p className="subtitle">
              Manual corrections are stored separately from original extraction confidence scores.
            </p>
            <form className="grid-form" onSubmit={handleSaveCorrections}>
              {correctionMessage ? (
                <div
                  className={`${correctionMessage.type === 'error' ? 'form-alert' : 'form-success'} full-span`}
                  role="status"
                >
                  {correctionMessage.text}
                </div>
              ) : null}

              <div className="form-field">
                <label htmlFor="corr-patientName">Patient Name</label>
                <input
                  id="corr-patientName"
                  type="text"
                  value={correctionForm.patientName}
                  onChange={(event) => {
                    setCorrectionForm((prev) =>
                      prev ? { ...prev, patientName: event.target.value } : prev,
                    );
                  }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="corr-dob">Date of Birth</label>
                <input
                  id="corr-dob"
                  type="date"
                  value={correctionForm.dateOfBirth}
                  onChange={(event) => {
                    setCorrectionForm((prev) =>
                      prev ? { ...prev, dateOfBirth: event.target.value } : prev,
                    );
                  }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="corr-mrn">MRN</label>
                <input
                  id="corr-mrn"
                  type="text"
                  value={correctionForm.mrn}
                  onChange={(event) => {
                    setCorrectionForm((prev) =>
                      prev ? { ...prev, mrn: event.target.value } : prev,
                    );
                  }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="corr-practice">Referring Practice</label>
                <input
                  id="corr-practice"
                  type="text"
                  value={correctionForm.referringPractice}
                  onChange={(event) => {
                    setCorrectionForm((prev) =>
                      prev ? { ...prev, referringPractice: event.target.value } : prev,
                    );
                  }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="corr-doctor">Referring Doctor</label>
                <input
                  id="corr-doctor"
                  type="text"
                  value={correctionForm.referringDoctor}
                  onChange={(event) => {
                    setCorrectionForm((prev) =>
                      prev ? { ...prev, referringDoctor: event.target.value } : prev,
                    );
                  }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="corr-letterDate">Letter Date</label>
                <input
                  id="corr-letterDate"
                  type="date"
                  value={correctionForm.letterDate}
                  onChange={(event) => {
                    setCorrectionForm((prev) =>
                      prev ? { ...prev, letterDate: event.target.value } : prev,
                    );
                  }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="corr-urgency">Urgency</label>
                <select
                  id="corr-urgency"
                  value={correctionForm.urgency}
                  onChange={(event) => {
                    setCorrectionForm((prev) =>
                      prev ? { ...prev, urgency: event.target.value as UrgencyLevel | '' } : prev,
                    );
                  }}
                >
                  <option value="">Select urgency</option>
                  {URGENCY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="corr-specialty">Specialty</label>
                <select
                  id="corr-specialty"
                  value={correctionForm.specialty}
                  onChange={(event) => {
                    setCorrectionForm((prev) =>
                      prev
                        ? { ...prev, specialty: event.target.value as ReferralSpecialty | '' }
                        : prev,
                    );
                  }}
                >
                  <option value="">Select specialty</option>
                  {SPECIALTY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="full-span">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={correctionMutation.isPending}
                >
                  {correctionMutation.isPending ? 'Saving Corrections...' : 'Save Corrections'}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </div>

      {triageQuery.data ? (
        <div className="summary-card section-gap">
          <div className="panel-header">
            <h2>E. Triage Information</h2>
            {user?.role === 'CLINICIAN' || user?.role === 'ADMIN' ? (
              <Link to={`/triage/${String(referral.id)}`} className="secondary-button link-btn">
                Open Triage Review
              </Link>
            ) : null}
          </div>
          <dl className="meta-list">
            <div>
              <dt>Applied Triage Rule</dt>
              <dd>{triageQuery.data.evaluation?.ruleSnapshot.name ?? '—'}</dd>
            </div>
            <div>
              <dt>Priority</dt>
              <dd>{triageQuery.data.triagePriority ?? 'NORMAL'}</dd>
            </div>
            <div>
              <dt>Acceptance Progress</dt>
              <dd>
                {triageQuery.data.currentAcceptanceCount} /{' '}
                {triageQuery.data.requiredAcceptanceCount}
              </dd>
            </div>
            <div>
              <dt>Triage Outcome</dt>
              <dd>{triageQuery.data.state}</dd>
            </div>
          </dl>

          {triageQuery.data.assignments.length > 0 ? (
            <div className="subpanel">
              <h3>Assigned Eligible Users</h3>
              <ul className="capability-list">
                {triageQuery.data.assignments.map((a) => (
                  <li key={a.id}>
                    <strong>{a.userName}</strong> ({a.userRole}) — {a.status}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {triageQuery.data.decisions.length > 0 ? (
            <div className="subpanel">
              <h3>Triage Decisions</h3>
              <ul className="capability-list">
                {triageQuery.data.decisions.map((d) => (
                  <li key={d.id}>
                    Cycle {d.triageCycle}: <strong>{d.userName}</strong> — {d.decision} on{' '}
                    {new Date(d.createdAt).toLocaleString()}
                    {d.reason ? ` (${d.reason})` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {user?.role === 'ADMIN' && referral.state === 'AWAITING_TRIAGE' ? (
            <form
              className="toolbar subpanel"
              onSubmit={(event) => {
                event.preventDefault();
                if (!reassignToUserId) {
                  setReassignError('Select a target assignee.');
                  return;
                }
                reassignMutation.mutate({
                  ...(reassignFromUserId ? { fromUserId: Number(reassignFromUserId) } : {}),
                  toUserId: Number(reassignToUserId),
                });
              }}
            >
              <select
                aria-label="Replace pending assignee"
                value={reassignFromUserId}
                onChange={(event) => {
                  setReassignFromUserId(event.target.value);
                }}
              >
                <option value="">Add assignee (keep existing)</option>
                {triageQuery.data.assignments
                  .filter((a) => a.status === 'PENDING')
                  .map((a) => (
                    <option key={a.userId} value={a.userId}>
                      Replace {a.userName}
                    </option>
                  ))}
              </select>
              <select
                aria-label="New triage assignee"
                value={reassignToUserId}
                onChange={(event) => {
                  setReassignToUserId(event.target.value);
                }}
              >
                <option value="">Select eligible user...</option>
                {(orgUsersQuery.data?.data ?? [])
                  .filter((u) => u.role === 'CLINICIAN' || u.role === 'ADMIN')
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.firstName} {u.lastName} ({u.role})
                    </option>
                  ))}
              </select>
              <button
                type="submit"
                className="secondary-button"
                disabled={reassignMutation.isPending}
              >
                Reassign Triage
              </button>
              {reassignError ? <span className="error-text">{reassignError}</span> : null}
            </form>
          ) : null}
        </div>
      ) : null}

      {canAccessNotes ? (
        <div className="section-gap">
          <TriageNotesCard
            notes={notesQuery.data ?? []}
            isLoading={notesQuery.isLoading}
            noteContent={noteContent}
            noteError={noteError}
            isSaving={noteMutation.isPending}
            inputId="detail-triage-note"
            onContentChange={setNoteContent}
            onSubmit={(trimmed) => {
              noteMutation.mutate(trimmed);
            }}
            onValidationError={setNoteError}
          />
        </div>
      ) : null}

      {canBook && (referral.state === 'TRIAGED' || referral.state === 'BOOKED') ? (
        <div className="summary-card section-gap">
          <h2>
            {referral.state === 'BOOKED'
              ? 'Rebook Appointment'
              : 'Book Appointment (Ready to Book)'}
          </h2>
          {referral.urgentDeadlineAt ? (
            <p className="subtitle">
              Urgent Deadline: {new Date(referral.urgentDeadlineAt).toLocaleString()} (
              {referral.urgentDeadlineTimezone})
            </p>
          ) : null}

          {referral.isOverdue || selectedAppointmentLate ? (
            <div className="form-alert" role="status">
              Late Booking Warning: This appointment or current time is past the urgent booking
              deadline. Booking is still permitted and will be recorded as late.
            </div>
          ) : null}

          {bookingError ? (
            <div className="form-alert" role="alert">
              {bookingError}
            </div>
          ) : null}

          <form
            className="grid-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!appointmentAt) {
                setBookingError('Appointment date and time are required.');
                return;
              }
              const parsed = new Date(appointmentAt);
              if (Number.isNaN(parsed.getTime())) {
                setBookingError('Invalid appointment date/time.');
                return;
              }
              bookMutation.mutate({
                appointmentAt: parsed.toISOString(),
                ...(appointmentReference.trim()
                  ? { appointmentReference: appointmentReference.trim() }
                  : {}),
              });
            }}
          >
            <div className="form-field">
              <label htmlFor="booking-datetime">Appointment Date &amp; Time</label>
              <input
                id="booking-datetime"
                type="datetime-local"
                value={appointmentAt}
                onChange={(event) => {
                  setAppointmentAt(event.target.value);
                }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="booking-reference">Appointment Reference (Optional)</label>
              <input
                id="booking-reference"
                type="text"
                placeholder="e.g. APT-2026-1042"
                value={appointmentReference}
                onChange={(event) => {
                  setAppointmentReference(event.target.value);
                }}
              />
            </div>

            <div className="full-span">
              <button type="submit" className="primary-button" disabled={bookMutation.isPending}>
                {bookMutation.isPending
                  ? 'Saving Booking...'
                  : referral.state === 'BOOKED'
                    ? 'Rebook Appointment'
                    : 'Confirm Booking'}
              </button>
            </div>
          </form>

          {(bookingsQuery.data ?? []).length > 0 ? (
            <div className="subpanel">
              <h3>Booking History</h3>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Appointment At</th>
                      <th>Reference</th>
                      <th>Type</th>
                      <th>Late</th>
                      <th>Booked By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(bookingsQuery.data ?? []).map((b) => (
                      <tr key={b.id}>
                        <td>{new Date(b.appointmentAt).toLocaleString()}</td>
                        <td>{b.appointmentReference ?? '—'}</td>
                        <td>{b.isRebooking ? 'Rebooking' : 'Initial Booking'}</td>
                        <td>{b.isLate ? 'Late' : 'On Time'}</td>
                        <td>{b.bookedByName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {canMarkSeen && referral.state === 'BOOKED' ? (
        <MarkSeenCard
          title="Mark Referral as Seen (Admin / Clinician)"
          seenReference={seenReference}
          seenError={seenError}
          isPending={seenMutation.isPending}
          onReferenceChange={setSeenReference}
          onSubmit={(trimmed) => {
            seenMutation.mutate(trimmed);
          }}
          onValidationError={setSeenError}
        />
      ) : null}

      <div className="summary-card section-gap">
        <h2>F. Referral History</h2>
        {historyQuery.isLoading ? (
          <p className="muted">Loading workflow history...</p>
        ) : (historyQuery.data ?? []).length === 0 ? (
          <p className="muted">No workflow history recorded.</p>
        ) : (
          <ul className="capability-list">
            {(historyQuery.data ?? []).map((entry) => (
              <li key={entry.id}>
                <strong>{entry.actionType}</strong> ({entry.previousState ?? 'NEW'} →{' '}
                {entry.newState}) by {entry.actorName} ({entry.actorRole}) on{' '}
                {new Date(entry.createdAt).toLocaleString()}
                {entry.comment ? ` — ${entry.comment}` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
