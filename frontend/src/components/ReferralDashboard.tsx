import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

import { extractApiErrorMessage } from '../api/client';
import { listAssigneesRequest, listReferralsRequest } from '../api/referrals';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import type {
  ReferralSortField,
  ReferralSpecialty,
  ReferralState,
  UrgencyLevel,
} from '../types/referral';
import {
  formatWorkflowStatusLabel,
  getUrgencyClass,
  getWorkflowStatusClass,
  REFERRAL_STATE_OPTIONS,
  SPECIALTY_OPTIONS,
  URGENCY_OPTIONS,
} from '../utils/referralConstants';

const SORT_FIELD_OPTIONS: Array<{ value: ReferralSortField; label: string }> = [
  { value: 'receivedAt', label: 'Received Date' },
  { value: 'updatedAt', label: 'Last Updated' },
  { value: 'urgentDeadlineAt', label: 'Booking Deadline' },
  { value: 'patientName', label: 'Patient Name' },
  { value: 'urgency', label: 'Urgency' },
  { value: 'state', label: 'Workflow Status' },
];

interface FilterDraftState {
  search: string;
  state: ReferralState | '';
  assignedClinicianId: string;
  specialty: ReferralSpecialty | '';
  urgency: UrgencyLevel | '';
  receivedFrom: string;
  receivedTo: string;
  overdueOnly: boolean;
  patientName: string;
  mrn: string;
  referringPractice: string;
  sortBy: ReferralSortField;
  sortOrder: 'asc' | 'desc';
}

function readFiltersFromSearchParams(params: URLSearchParams): {
  page: number;
  filters: FilterDraftState;
} {
  const pageRaw = Number(params.get('page') ?? '1');
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;

  const sortByParam = params.get('sortBy');
  const validSortBy: ReferralSortField = SORT_FIELD_OPTIONS.some((o) => o.value === sortByParam)
    ? (sortByParam as ReferralSortField)
    : 'receivedAt';

  const sortOrder = params.get('sortOrder') === 'asc' ? 'asc' : 'desc';

  return {
    page,
    filters: {
      search: params.get('search') ?? '',
      state: (params.get('state') as ReferralState | null) ?? '',
      assignedClinicianId: params.get('assignedClinicianId') ?? '',
      specialty: (params.get('specialty') as ReferralSpecialty | null) ?? '',
      urgency: (params.get('urgency') as UrgencyLevel | null) ?? '',
      receivedFrom: params.get('receivedFrom') ?? '',
      receivedTo: params.get('receivedTo') ?? '',
      overdueOnly: params.get('overdueOnly') === 'true',
      patientName: params.get('patientName') ?? '',
      mrn: params.get('mrn') ?? '',
      referringPractice: params.get('referringPractice') ?? '',
      sortBy: validSortBy,
      sortOrder,
    },
  };
}

export function ReferralDashboard() {
  const { user } = useAuth();
  const { isConnected } = useRealtime();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const parsed = readFiltersFromSearchParams(searchParams);
  const [draft, setDraft] = useState<FilterDraftState>(parsed.filters);

  useEffect(() => {
    setDraft(readFiltersFromSearchParams(searchParams).filters);
  }, [searchParams]);

  const assigneesQuery = useQuery({
    queryKey: ['referral-assignees'],
    queryFn: listAssigneesRequest,
    enabled: Boolean(user),
  });

  const referralsQuery = useQuery({
    queryKey: ['referrals', parsed.page, parsed.filters],
    queryFn: () =>
      listReferralsRequest({
        page: parsed.page,
        limit: 10,
        search: parsed.filters.search,
        state: parsed.filters.state,
        assignedClinicianId: parsed.filters.assignedClinicianId
          ? Number(parsed.filters.assignedClinicianId)
          : undefined,
        specialty: parsed.filters.specialty,
        urgency: parsed.filters.urgency,
        receivedFrom: parsed.filters.receivedFrom,
        receivedTo: parsed.filters.receivedTo,
        overdueOnly: parsed.filters.overdueOnly,
        patientName: parsed.filters.patientName,
        mrn: parsed.filters.mrn,
        referringPractice: parsed.filters.referringPractice,
        sortBy: parsed.filters.sortBy,
        sortOrder: parsed.filters.sortOrder,
      }),
    enabled: Boolean(user),
  });

  const commitFiltersToUrl = (nextFilters: FilterDraftState, nextPage = 1): void => {
    const next = new URLSearchParams();
    if (nextPage > 1) {
      next.set('page', String(nextPage));
    }
    if (nextFilters.search.trim()) {
      next.set('search', nextFilters.search.trim());
    }
    if (nextFilters.state) {
      next.set('state', nextFilters.state);
    }
    if (nextFilters.assignedClinicianId) {
      next.set('assignedClinicianId', nextFilters.assignedClinicianId);
    }
    if (nextFilters.specialty) {
      next.set('specialty', nextFilters.specialty);
    }
    if (nextFilters.urgency) {
      next.set('urgency', nextFilters.urgency);
    }
    if (nextFilters.receivedFrom) {
      next.set('receivedFrom', nextFilters.receivedFrom);
    }
    if (nextFilters.receivedTo) {
      next.set('receivedTo', nextFilters.receivedTo);
    }
    if (nextFilters.overdueOnly) {
      next.set('overdueOnly', 'true');
    }
    if (nextFilters.patientName.trim()) {
      next.set('patientName', nextFilters.patientName.trim());
    }
    if (nextFilters.mrn.trim()) {
      next.set('mrn', nextFilters.mrn.trim());
    }
    if (nextFilters.referringPractice.trim()) {
      next.set('referringPractice', nextFilters.referringPractice.trim());
    }
    if (nextFilters.sortBy !== 'receivedAt') {
      next.set('sortBy', nextFilters.sortBy);
    }
    if (nextFilters.sortOrder !== 'desc') {
      next.set('sortOrder', nextFilters.sortOrder);
    }
    setSearchParams(next);
  };

  const handleFilterSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    commitFiltersToUrl(draft, 1);
  };

  const handleResetFilters = (): void => {
    const clean: FilterDraftState = {
      search: '',
      state: '',
      assignedClinicianId: '',
      specialty: '',
      urgency: '',
      receivedFrom: '',
      receivedTo: '',
      overdueOnly: false,
      patientName: '',
      mrn: '',
      referringPractice: '',
      sortBy: 'receivedAt',
      sortOrder: 'desc',
    };
    setDraft(clean);
    setSearchParams(new URLSearchParams());
  };

  const returnTo = `${location.pathname}${location.search}`;
  const assignees = assigneesQuery.data ?? [];

  return (
    <div className="summary-card section-gap">
      <div className="panel-header">
        <div>
          <h2>Referral Management Dashboard</h2>
          <p className="subtitle">
            {user?.role === 'CLINICIAN'
              ? 'Referrals assigned to you for triage review or clinical follow-up.'
              : 'Live operational view of organisation referrals, urgent deadlines, and triage workflow.'}
          </p>
        </div>
        <span
          className={`status-pill ${isConnected ? 'status-up' : 'status-pending'}`}
          aria-label="Real-time connection status"
        >
          {isConnected ? 'Live Updates Active' : 'Sync Ready'}
        </span>
      </div>

      <form className="dashboard-filters" onSubmit={handleFilterSubmit}>
        <div className="filter-grid">
          <div className="form-field">
            <label htmlFor="dash-search">Search</label>
            <input
              id="dash-search"
              type="search"
              placeholder="Reference, patient, MRN, or practice..."
              value={draft.search}
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, search: event.target.value }));
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="dash-state">Referral Status</label>
            <select
              id="dash-state"
              value={draft.state}
              onChange={(event) => {
                const next = { ...draft, state: event.target.value as ReferralState | '' };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            >
              <option value="">All Statuses</option>
              {REFERRAL_STATE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="dash-clinician">Assigned Clinician</label>
            <select
              id="dash-clinician"
              value={draft.assignedClinicianId}
              onChange={(event) => {
                const next = { ...draft, assignedClinicianId: event.target.value };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            >
              <option value="">All Clinicians</option>
              {assignees.map((assignee) => (
                <option key={assignee.id} value={assignee.id}>
                  {assignee.firstName} {assignee.lastName} ({assignee.role})
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="dash-specialty">Specialty</label>
            <select
              id="dash-specialty"
              value={draft.specialty}
              onChange={(event) => {
                const next = { ...draft, specialty: event.target.value as ReferralSpecialty | '' };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            >
              <option value="">All Specialties</option>
              {SPECIALTY_OPTIONS.map((spec) => (
                <option key={spec} value={spec}>
                  {spec}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="dash-urgency">Urgency</label>
            <select
              id="dash-urgency"
              value={draft.urgency}
              onChange={(event) => {
                const next = { ...draft, urgency: event.target.value as UrgencyLevel | '' };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            >
              <option value="">All Urgencies</option>
              {URGENCY_OPTIONS.map((urg) => (
                <option key={urg} value={urg}>
                  {urg}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="dash-patient-name">Patient Name</label>
            <input
              id="dash-patient-name"
              type="text"
              placeholder="Filter by patient name"
              value={draft.patientName}
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, patientName: event.target.value }));
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="dash-mrn">MRN</label>
            <input
              id="dash-mrn"
              type="text"
              placeholder="Filter by MRN"
              value={draft.mrn}
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, mrn: event.target.value }));
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="dash-practice">Referring Practice</label>
            <input
              id="dash-practice"
              type="text"
              placeholder="Filter by practice"
              value={draft.referringPractice}
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, referringPractice: event.target.value }));
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="dash-received-from">Received From</label>
            <input
              id="dash-received-from"
              type="date"
              value={draft.receivedFrom}
              onChange={(event) => {
                const next = { ...draft, receivedFrom: event.target.value };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="dash-received-to">Received To</label>
            <input
              id="dash-received-to"
              type="date"
              value={draft.receivedTo}
              onChange={(event) => {
                const next = { ...draft, receivedTo: event.target.value };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="dash-sort-by">Sort By</label>
            <select
              id="dash-sort-by"
              value={draft.sortBy}
              onChange={(event) => {
                const next = { ...draft, sortBy: event.target.value as ReferralSortField };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            >
              {SORT_FIELD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="dash-sort-order">Sort Direction</label>
            <select
              id="dash-sort-order"
              value={draft.sortOrder}
              onChange={(event) => {
                const next = { ...draft, sortOrder: event.target.value as 'asc' | 'desc' };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            >
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </div>
        </div>

        <div className="toolbar section-gap-sm">
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={draft.overdueOnly}
              onChange={(event) => {
                const next = { ...draft, overdueOnly: event.target.checked };
                setDraft(next);
                commitFiltersToUrl(next, 1);
              }}
            />
            <span>Overdue Urgent Referrals Only</span>
          </label>
          <div className="actions-cell">
            <button type="submit" className="primary-button">
              Apply Filters
            </button>
            <button type="button" className="secondary-button" onClick={handleResetFilters}>
              Reset Filters
            </button>
          </div>
        </div>
      </form>

      {referralsQuery.isLoading ? (
        <div className="skeleton-list" aria-busy="true" aria-label="Loading referrals">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      ) : referralsQuery.isError ? (
        <div className="form-alert" role="alert">
          {extractApiErrorMessage(referralsQuery.error, 'Failed to load referrals.')}
        </div>
      ) : referralsQuery.data ? (
        <>
          <div className="table-scroll section-gap-sm">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Patient &amp; MRN</th>
                  <th>Referring Source</th>
                  <th>Specialty &amp; Urgency</th>
                  <th>Status</th>
                  <th>Assigned Clinician(s)</th>
                  <th>Received</th>
                  <th>Booking Deadline</th>
                  <th>Last Updated</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {referralsQuery.data.data.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="muted">
                      No referrals match your current filters.
                    </td>
                  </tr>
                ) : (
                  referralsQuery.data.data.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.referenceNumber || `#${String(item.id)}`}</strong>
                        <div className="muted">{item.originalFilename}</div>
                      </td>
                      <td>
                        <div>
                          <strong>
                            {item.patient?.fullName ?? item.extractedPatientName ?? 'Pending match'}
                          </strong>
                        </div>
                        <div className="muted">MRN: {item.mrn ?? item.patient?.mrn ?? '—'}</div>
                      </td>
                      <td>
                        <div>{item.referringPractice ?? '—'}</div>
                        <div className="muted">{item.referringDoctor ?? '—'}</div>
                      </td>
                      <td>
                        <div>{item.specialty ?? '—'}</div>
                        {item.urgency ? (
                          <span className={`status-pill ${getUrgencyClass(item.urgency)}`}>
                            {item.urgency}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <span className={`status-pill ${getWorkflowStatusClass(item.state)}`}>
                          {formatWorkflowStatusLabel(item.state)}
                        </span>
                        {item.requiredAcceptanceCount > 0 ? (
                          <div className="muted">
                            {item.currentAcceptanceCount}/{item.requiredAcceptanceCount} acceptances
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {item.assignedClinicians.length > 0 ? (
                          <ul className="compact-list">
                            {item.assignedClinicians.map((clin) => (
                              <li key={clin.id}>
                                {clin.fullName} ({clin.status})
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="muted">Unassigned</span>
                        )}
                      </td>
                      <td>{new Date(item.receivedAt).toLocaleString()}</td>
                      <td>
                        {item.urgentDeadlineAt ? (
                          <>
                            <div>{new Date(item.urgentDeadlineAt).toLocaleString()}</div>
                            {item.isOverdue ? (
                              <span className="status-pill status-down">OVERDUE</span>
                            ) : item.bookedLate ? (
                              <span className="status-pill status-pending">BOOKED LATE</span>
                            ) : null}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{new Date(item.updatedAt).toLocaleString()}</td>
                      <td className="actions-cell">
                        <Link
                          to={`/referrals/${String(item.id)}`}
                          state={{ returnTo }}
                          className="secondary-button link-btn"
                        >
                          View Details
                        </Link>
                        {user?.role === 'CLINICIAN' ? (
                          <Link
                            to={`/triage/${String(item.id)}`}
                            className="primary-button link-btn"
                          >
                            Triage
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="pagination-bar">
            <span className="muted">
              Page {referralsQuery.data.pagination.page} of{' '}
              {referralsQuery.data.pagination.totalPages} ({referralsQuery.data.pagination.total}{' '}
              total)
            </span>
            <div className="pagination-buttons">
              <button
                type="button"
                className="secondary-button"
                disabled={parsed.page <= 1}
                onClick={() => {
                  commitFiltersToUrl(parsed.filters, Math.max(1, parsed.page - 1));
                }}
              >
                Previous
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={parsed.page >= referralsQuery.data.pagination.totalPages}
                onClick={() => {
                  commitFiltersToUrl(parsed.filters, parsed.page + 1);
                }}
              >
                Next
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
