import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import {
  createReportExportRequest,
  downloadReportExportBlob,
  listReportExportsRequest,
} from '../api/adminPhase6';
import { extractApiErrorMessage } from '../api/client';

export function AdminExportsPage() {
  const queryClient = useQueryClient();

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [urgency, setUrgency] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const exportsQuery = useQuery({
    queryKey: ['admin-report-exports'],
    queryFn: listReportExportsRequest,
    refetchInterval: (query) => {
      const hasInFlight = (query.state.data ?? []).some(
        (job) => job.status === 'PENDING' || job.status === 'PROCESSING',
      );
      return hasInFlight ? 3000 : false;
    },
  });

  const createMutation = useMutation({
    mutationFn: (payload: Parameters<typeof createReportExportRequest>[0]) =>
      createReportExportRequest(payload),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-report-exports'] });
    },
    onError: (err) => {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to request CSV export.'));
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    createMutation.mutate({
      from: from || undefined,
      to: to || undefined,
      state: stateFilter || undefined,
      specialty: specialty || undefined,
      urgency: urgency || undefined,
    });
  };

  const handleDownload = async (exportId: number): Promise<void> => {
    setDownloadingId(exportId);
    setErrorMsg(null);
    try {
      const blob = await downloadReportExportBlob(exportId);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `heron-referrals-export-${String(exportId)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to download CSV export.'));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <section className="dashboard">
      <h1>Asynchronous CSV Exports</h1>
      <p className="subtitle">
        Request large background referral CSV exports (streamed in batches to private storage;
        triage notes are excluded).
      </p>

      {errorMsg ? (
        <div className="form-alert" role="alert">
          {errorMsg}
        </div>
      ) : null}

      <div className="summary-card section-gap">
        <h2>Request CSV Export</h2>
        <form className="filter-grid" onSubmit={handleSubmit}>
          <div className="form-field">
            <label htmlFor="export-from">From Date</label>
            <input
              id="export-from"
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="export-to">To Date</label>
            <input
              id="export-to"
              type="date"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="export-state">Status</label>
            <select
              id="export-state"
              value={stateFilter}
              onChange={(event) => {
                setStateFilter(event.target.value);
              }}
            >
              <option value="">All Statuses</option>
              <option value="RECEIVED">Received</option>
              <option value="AWAITING_TRIAGE">Awaiting Triage</option>
              <option value="ON_HOLD">On Hold</option>
              <option value="REJECTED">Rejected</option>
              <option value="TRIAGED">Triaged</option>
              <option value="BOOKED">Booked</option>
              <option value="SEEN">Seen</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="export-specialty">Specialty</label>
            <select
              id="export-specialty"
              value={specialty}
              onChange={(event) => {
                setSpecialty(event.target.value);
              }}
            >
              <option value="">All Specialties</option>
              <option value="Cardiology">Cardiology</option>
              <option value="Dermatology">Dermatology</option>
              <option value="Orthopaedics">Orthopaedics</option>
              <option value="Neurology">Neurology</option>
              <option value="Gastroenterology">Gastroenterology</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="export-urgency">Urgency</label>
            <select
              id="export-urgency"
              value={urgency}
              onChange={(event) => {
                setUrgency(event.target.value);
              }}
            >
              <option value="">All Urgencies</option>
              <option value="Routine">Routine</option>
              <option value="Soon">Soon</option>
              <option value="Urgent">Urgent</option>
            </select>
          </div>

          <div className="actions-cell align-end">
            <button type="submit" className="primary-button" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Requesting...' : 'Request CSV Export'}
            </button>
          </div>
        </form>
      </div>

      <div className="summary-card section-gap">
        <div className="panel-header">
          <h2>Export Jobs</h2>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              void queryClient.invalidateQueries({ queryKey: ['admin-report-exports'] });
            }}
          >
            Refresh
          </button>
        </div>

        {exportsQuery.isLoading ? <p className="muted">Loading export jobs...</p> : null}
        {exportsQuery.isError ? (
          <div className="form-alert" role="alert">
            {extractApiErrorMessage(exportsQuery.error, 'Unable to load export jobs.')}
          </div>
        ) : null}
        {exportsQuery.data && exportsQuery.data.length === 0 ? (
          <p className="muted">No CSV export jobs requested yet.</p>
        ) : null}
        {exportsQuery.data && exportsQuery.data.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Requested</th>
                  <th>Status</th>
                  <th>Filters</th>
                  <th>Rows</th>
                  <th>Completed</th>
                  <th>Expires</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {exportsQuery.data.map((job) => (
                  <tr key={job.id}>
                    <td>{new Date(job.createdAt).toLocaleString()}</td>
                    <td>
                      <span
                        className={`status-pill ${
                          job.status === 'COMPLETED'
                            ? 'status-up'
                            : job.status === 'FAILED'
                              ? 'status-down'
                              : 'status-pending'
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td>
                      <code>{JSON.stringify(job.filters)}</code>
                    </td>
                    <td>{job.recordCount ?? '—'}</td>
                    <td>{job.completedAt ? new Date(job.completedAt).toLocaleString() : '—'}</td>
                    <td>{job.expiresAt ? new Date(job.expiresAt).toLocaleString() : '—'}</td>
                    <td>
                      {job.status === 'COMPLETED' ? (
                        <button
                          type="button"
                          className="primary-button"
                          disabled={downloadingId === job.id}
                          onClick={() => {
                            void handleDownload(job.id);
                          }}
                        >
                          {downloadingId === job.id ? 'Downloading...' : 'Download CSV'}
                        </button>
                      ) : job.failureSummary ? (
                        <span className="muted">{job.failureSummary}</span>
                      ) : (
                        <span className="muted">Processing...</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  );
}
