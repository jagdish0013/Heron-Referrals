import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { extractApiErrorMessage, parseVersionConflictError } from '../api/client';
import {
  createTriageNoteRequest,
  getReferralRequest,
  getTriageDetailsRequest,
  listTriageNotesRequest,
  listWorkflowHistoryRequest,
  markReferralSeenRequest,
  submitTriageDecisionRequest,
} from '../api/referrals';
import { MarkSeenCard } from '../components/MarkSeenCard';
import { PdfLetterViewer } from '../components/PdfLetterViewer';
import { PresenceBanner } from '../components/PresenceBanner';
import { TriageNotesCard } from '../components/TriageNotesCard';
import { VersionConflictAlert } from '../components/VersionConflictAlert';
import { useAuth } from '../context/AuthContext';
import { useReferralPresence } from '../context/RealtimeContext';
import type { TriageDecisionType } from '../types/referral';

function parseRouteId(rawId: string | undefined): number | null {
  if (!rawId) {
    return null;
  }
  const parsed = Number(rawId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function TriageDetailPage() {
  const { id } = useParams<{ id: string }>();
  const referralId = parseRouteId(id);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const viewers = useReferralPresence(referralId ?? undefined);

  const [noteContent, setNoteContent] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'REJECT' | 'ON_HOLD' | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [seenReference, setSeenReference] = useState('');
  const [seenError, setSeenError] = useState<string | null>(null);
  const [versionConflict, setVersionConflict] = useState<string | null>(null);

  const referralQuery = useQuery({
    queryKey: ['referral', referralId],
    queryFn: () => getReferralRequest(referralId ?? 0),
    enabled: Boolean(referralId),
  });

  const triageQuery = useQuery({
    queryKey: ['triage', referralId],
    queryFn: () => getTriageDetailsRequest(referralId ?? 0),
    enabled: Boolean(referralId),
  });

  const notesQuery = useQuery({
    queryKey: ['triage-notes', referralId],
    queryFn: () => listTriageNotesRequest(referralId ?? 0),
    enabled: Boolean(referralId && referralQuery.data),
  });

  const historyQuery = useQuery({
    queryKey: ['referral-history', referralId],
    queryFn: () => listWorkflowHistoryRequest(referralId ?? 0),
    enabled: Boolean(referralId && referralQuery.data),
  });

  useEffect(() => {
    if (referralQuery.data?.appointmentReference) {
      setSeenReference(referralQuery.data.appointmentReference);
    }
  }, [referralQuery.data?.appointmentReference]);

  const invalidateAll = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['referral', referralId] }),
      queryClient.invalidateQueries({ queryKey: ['triage', referralId] }),
      queryClient.invalidateQueries({ queryKey: ['triage-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['referral-history', referralId] }),
    ]);
  };

  const handleMutationError = (
    error: unknown,
    fallback: string,
    setError: (msg: string) => void,
  ): void => {
    const conflict = parseVersionConflictError(error);
    if (conflict.isConflict) {
      setVersionConflict(conflict.message);
      setPendingAction(null);
      return;
    }
    setError(extractApiErrorMessage(error, fallback));
  };

  const decisionMutation = useMutation({
    mutationFn: (payload: { decision: TriageDecisionType; reason?: string }) =>
      submitTriageDecisionRequest(referralId ?? 0, {
        ...payload,
        expectedVersion: referralQuery.data?.version,
      }),
    onSuccess: async () => {
      setPendingAction(null);
      setActionReason('');
      setDecisionError(null);
      setVersionConflict(null);
      await invalidateAll();
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to submit triage decision.', setDecisionError);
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

  const seenMutation = useMutation({
    mutationFn: (appointmentReference: string) =>
      markReferralSeenRequest(referralId ?? 0, appointmentReference, referralQuery.data?.version),
    onSuccess: async () => {
      setSeenError(null);
      setVersionConflict(null);
      await invalidateAll();
    },
    onError: (error) => {
      handleMutationError(error, 'Failed to mark referral as Seen.', setSeenError);
    },
  });

  if (!referralId) {
    return (
      <section className="not-found">
        <h1>Invalid Referral ID</h1>
        <p className="error-text">The requested referral ID is not a valid numeric identifier.</p>
        <Link to="/triage" className="back-link">
          Back to Triage Queue
        </Link>
      </section>
    );
  }

  if (referralQuery.isLoading || triageQuery.isLoading) {
    return <p className="muted">Loading triage details...</p>;
  }

  if (referralQuery.isError || !referralQuery.data || !triageQuery.data) {
    return (
      <section className="not-found">
        <h1>Triage View Unavailable</h1>
        <p className="error-text">
          {extractApiErrorMessage(
            referralQuery.error ?? triageQuery.error,
            'You are not authorised to view this triage record.',
          )}
        </p>
        <Link to="/triage" className="back-link">
          Back to Triage Queue
        </Link>
      </section>
    );
  }

  const referral = referralQuery.data;
  const triage = triageQuery.data;
  const fields = referral.extraction?.extractedFields;
  const corrections = referral.extraction?.manualCorrections;

  return (
    <section className="page-section">
      <div className="dashboard-header">
        <div>
          <Link to="/triage" className="back-link">
            ← Back to Triage Queue
          </Link>
          <h1>Triage Review: {referral.patient?.fullName ?? referral.originalFilename}</h1>
          <p className="subtitle">
            {referral.referenceNumber || `Referral #${String(referral.id)}`} · ID: #{referral.id}
          </p>
        </div>
        <div className="badge-group">
          <span className="role-pill">State: {referral.state}</span>
          <span className="role-pill">Priority: {triage.triagePriority ?? 'NORMAL'}</span>
          <span className="role-pill">
            Acceptances: {triage.currentAcceptanceCount}/{triage.requiredAcceptanceCount}
          </span>
          <span className="role-pill">v{referral.version}</span>
        </div>
      </div>

      <PresenceBanner viewers={viewers} currentUserId={user?.id} />

      <VersionConflictAlert
        message={versionConflict}
        isReloading={referralQuery.isFetching}
        onReload={() => {
          setVersionConflict(null);
          void invalidateAll();
        }}
      />

      <div className="two-column-grid">
        <div className="summary-card">
          <h2>Patient &amp; Reviewed Referral Information</h2>
          <dl className="meta-list">
            <div>
              <dt>Patient</dt>
              <dd>{referral.patient?.fullName ?? '—'}</dd>
            </div>
            <div>
              <dt>DOB / Age at Submission</dt>
              <dd>
                {referral.patient?.dateOfBirth ?? '—'} (
                {triage.evaluation?.evaluatedAgeYears ?? '—'} yrs)
              </dd>
            </div>
            <div>
              <dt>MRN</dt>
              <dd>{referral.patient?.mrn ?? '—'}</dd>
            </div>
            <div>
              <dt>Specialty</dt>
              <dd>{corrections?.specialty ?? fields?.specialty.value ?? '—'}</dd>
            </div>
            <div>
              <dt>Urgency</dt>
              <dd>{corrections?.urgency ?? fields?.urgency.value ?? '—'}</dd>
            </div>
            <div>
              <dt>Referring Practice</dt>
              <dd>{corrections?.referringPractice ?? fields?.referringPractice.value ?? '—'}</dd>
            </div>
            <div>
              <dt>Applied Rule</dt>
              <dd>{triage.evaluation?.ruleSnapshot.name ?? '—'}</dd>
            </div>
            {referral.urgentDeadlineAt ? (
              <div>
                <dt>Urgent Deadline</dt>
                <dd>
                  {new Date(referral.urgentDeadlineAt).toLocaleString()}{' '}
                  {referral.isOverdue ? '(OVERDUE)' : ''}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>

        <PdfLetterViewer
          referralId={referral.id}
          filename={referral.originalFilename}
          title="Referral Letter PDF"
        />
      </div>

      {triage.canCurrentUserTriage ? (
        <div className="summary-card section-gap">
          <h2>Clinical Triage Decision</h2>
          {decisionError ? (
            <div className="form-alert" role="alert">
              {decisionError}
            </div>
          ) : null}

          {pendingAction ? (
            <div className="confirm-box" role="dialog" aria-label="Confirm triage action">
              <p>
                {pendingAction === 'REJECT'
                  ? 'Rejecting a referral is final and cannot be reopened. Enter the mandatory rejection reason:'
                  : 'Putting a referral on hold returns it to the Coordinator for additional information. Enter the mandatory hold comment:'}
              </p>
              <div className="form-field">
                <label htmlFor="triage-action-reason">
                  {pendingAction === 'REJECT' ? 'Rejection Reason' : 'Hold Comment'}
                </label>
                <textarea
                  id="triage-action-reason"
                  rows={3}
                  value={actionReason}
                  onChange={(event) => {
                    setActionReason(event.target.value);
                  }}
                />
              </div>
              <div className="actions-cell section-gap-sm">
                <button
                  type="button"
                  className="primary-button"
                  disabled={decisionMutation.isPending}
                  onClick={() => {
                    if (!actionReason.trim()) {
                      setDecisionError('A reason or comment is mandatory.');
                      return;
                    }
                    decisionMutation.mutate({
                      decision: pendingAction,
                      reason: actionReason.trim(),
                    });
                  }}
                >
                  Confirm {pendingAction === 'REJECT' ? 'Rejection' : 'On Hold'}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setPendingAction(null);
                    setActionReason('');
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="actions-cell">
              <button
                type="button"
                className="primary-button"
                disabled={decisionMutation.isPending}
                onClick={() => {
                  decisionMutation.mutate({ decision: 'ACCEPT' });
                }}
              >
                Accept Referral
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={decisionMutation.isPending}
                onClick={() => {
                  setDecisionError(null);
                  setPendingAction('ON_HOLD');
                }}
              >
                Put On Hold
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={decisionMutation.isPending}
                onClick={() => {
                  setDecisionError(null);
                  setPendingAction('REJECT');
                }}
              >
                Reject Referral
              </button>
            </div>
          )}
        </div>
      ) : null}

      {referral.state === 'BOOKED' ? (
        <MarkSeenCard
          title="Mark Referral as Seen"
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

      <div className="two-column-grid section-gap">
        <div className="summary-card">
          <h2>Approvers &amp; Previous Decisions</h2>
          {triage.assignments.length === 0 ? (
            <p className="muted">No active assignments.</p>
          ) : (
            <ul className="capability-list">
              {triage.assignments.map((a) => (
                <li key={a.id}>
                  <strong>{a.userName}</strong> ({a.userRole}) — {a.status}
                </li>
              ))}
            </ul>
          )}

          {triage.decisions.length > 0 ? (
            <div className="subpanel">
              <h3>Decision Log</h3>
              <ul className="capability-list">
                {triage.decisions.map((d) => (
                  <li key={d.id}>
                    Cycle {d.triageCycle}: <strong>{d.userName}</strong> — {d.decision}
                    {d.reason ? ` (${d.reason})` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <TriageNotesCard
          notes={notesQuery.data ?? []}
          isLoading={notesQuery.isLoading}
          noteContent={noteContent}
          noteError={noteError}
          isSaving={noteMutation.isPending}
          inputId="triage-note-input"
          onContentChange={setNoteContent}
          onSubmit={(trimmed) => {
            noteMutation.mutate(trimmed);
          }}
          onValidationError={setNoteError}
        />
      </div>

      <div className="summary-card section-gap">
        <h2>Workflow History</h2>
        {(historyQuery.data ?? []).length === 0 ? (
          <p className="muted">No workflow history recorded.</p>
        ) : (
          <ul className="capability-list">
            {(historyQuery.data ?? []).map((entry) => (
              <li key={entry.id}>
                <strong>{entry.actionType}</strong> ({entry.previousState ?? 'NEW'} →{' '}
                {entry.newState}) by {entry.actorName} on{' '}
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
