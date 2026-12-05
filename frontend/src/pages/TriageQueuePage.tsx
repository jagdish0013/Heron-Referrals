import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { extractApiErrorMessage } from '../api/client';
import { listTriageQueueRequest } from '../api/referrals';
import type { ReferralState } from '../types/referral';

const TRIAGE_QUEUE_STATES: Array<{ value: '' | ReferralState; label: string }> = [
  { value: '', label: 'All Triage & Follow-up States' },
  { value: 'AWAITING_TRIAGE', label: 'AWAITING_TRIAGE' },
  { value: 'TRIAGED', label: 'TRIAGED' },
  { value: 'BOOKED', label: 'BOOKED' },
  { value: 'ON_HOLD', label: 'ON_HOLD' },
  { value: 'REJECTED', label: 'REJECTED' },
  { value: 'SEEN', label: 'SEEN' },
];

export function TriageQueuePage() {
  const [page, setPage] = useState(1);
  const [stateFilter, setStateFilter] = useState<'' | ReferralState>('AWAITING_TRIAGE');

  const queueQuery = useQuery({
    queryKey: ['triage-queue', page, stateFilter],
    queryFn: () =>
      listTriageQueueRequest({
        page,
        limit: 10,
        state: stateFilter,
      }),
  });

  return (
    <section className="page-section">
      <div className="dashboard-header">
        <div>
          <h1>Clinician Triage Queue</h1>
          <p className="subtitle">
            Review referrals assigned for your clinical triage decision, record notes, or mark
            booked patients as Seen.
          </p>
        </div>
      </div>

      <div className="summary-card">
        <div className="toolbar">
          <select
            aria-label="Filter triage queue by state"
            value={stateFilter}
            onChange={(event) => {
              setPage(1);
              setStateFilter(event.target.value as '' | ReferralState);
            }}
          >
            {TRIAGE_QUEUE_STATES.map((opt) => (
              <option key={opt.label} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {queueQuery.isLoading ? (
          <p className="muted">Loading triage queue...</p>
        ) : queueQuery.isError ? (
          <p className="error-text">
            {extractApiErrorMessage(queueQuery.error, 'Failed to load triage queue.')}
          </p>
        ) : queueQuery.data ? (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Specialty &amp; Urgency</th>
                    <th>Priority</th>
                    <th>State &amp; Progress</th>
                    <th>Urgent Deadline</th>
                    <th>My Assignment</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {queueQuery.data.data.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="muted">
                        No referrals match this filter.
                      </td>
                    </tr>
                  ) : (
                    queueQuery.data.data.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>
                            {item.patient?.fullName ?? item.extractedPatientName ?? '—'}
                          </strong>
                          <div className="muted">ID: #{item.id}</div>
                        </td>
                        <td>
                          {item.specialty ?? '—'} / {item.urgency ?? '—'}
                        </td>
                        <td>
                          <span className="role-pill">{item.triagePriority ?? 'NORMAL'}</span>
                        </td>
                        <td>
                          <span className="role-pill">{item.state}</span>
                          <div className="muted">
                            {item.currentAcceptanceCount}/{item.requiredAcceptanceCount} acceptances
                          </div>
                        </td>
                        <td>
                          {item.urgentDeadlineAt ? (
                            <>
                              <div>{new Date(item.urgentDeadlineAt).toLocaleString()}</div>
                              {item.isOverdue ? (
                                <span className="status-pill status-down">OVERDUE</span>
                              ) : null}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>{item.myAssignmentStatus ?? '—'}</td>
                        <td>
                          <Link
                            to={`/triage/${String(item.id)}`}
                            className="secondary-button link-btn"
                          >
                            Open Triage
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <span className="muted">
                Page {queueQuery.data.pagination.page} of {queueQuery.data.pagination.totalPages} (
                {queueQuery.data.pagination.total} total)
              </span>
              <div className="pagination-buttons">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={page <= 1}
                  onClick={() => {
                    setPage((prev) => Math.max(1, prev - 1));
                  }}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={page >= queueQuery.data.pagination.totalPages}
                  onClick={() => {
                    setPage((prev) => prev + 1);
                  }}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
