import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import {
  getAverageBookingTimeReportRequest,
  getReferralsBySpecialtyReportRequest,
  getUrgentReferralsReportRequest,
} from '../api/adminPhase6';
import { extractApiErrorMessage } from '../api/client';

export function AdminReportsPage() {
  const [fromDraft, setFromDraft] = useState('');
  const [toDraft, setToDraft] = useState('');
  const [filters, setFilters] = useState<{ from?: string; to?: string }>({});

  const urgentQuery = useQuery({
    queryKey: ['admin-report-urgent', filters],
    queryFn: () => getUrgentReferralsReportRequest(filters),
  });

  const specialtyQuery = useQuery({
    queryKey: ['admin-report-specialty', filters],
    queryFn: () => getReferralsBySpecialtyReportRequest(filters),
  });

  const bookingTimeQuery = useQuery({
    queryKey: ['admin-report-booking-time', filters],
    queryFn: () => getAverageBookingTimeReportRequest(filters),
  });

  const handleApply = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setFilters({
      from: fromDraft || undefined,
      to: toDraft || undefined,
    });
  };

  const handleReset = (): void => {
    setFromDraft('');
    setToDraft('');
    setFilters({});
  };

  const maxUrgentMonthCount = Math.max(
    1,
    ...(urgentQuery.data?.months.map((m) => m.totalUrgentReferrals) ?? [1]),
  );

  return (
    <section className="dashboard">
      <div className="panel-header">
        <div>
          <h1>Clinical &amp; Operational Reporting</h1>
          <p className="subtitle">
            Organisation-timezone reports for urgent referrals, specialty volume, and
            received-to-booked turnaround times.
          </p>
        </div>
        <Link to="/admin/exports" className="primary-button link-btn">
          Async CSV Exports
        </Link>
      </div>

      <div className="summary-card section-gap">
        <form className="filter-grid" onSubmit={handleApply}>
          <div className="form-field">
            <label htmlFor="report-from">From Date</label>
            <input
              id="report-from"
              type="date"
              value={fromDraft}
              onChange={(event) => {
                setFromDraft(event.target.value);
              }}
            />
          </div>
          <div className="form-field">
            <label htmlFor="report-to">To Date</label>
            <input
              id="report-to"
              type="date"
              value={toDraft}
              onChange={(event) => {
                setToDraft(event.target.value);
              }}
            />
          </div>
          <div className="actions-cell align-end">
            <button type="submit" className="primary-button">
              Apply Date Range
            </button>
            <button type="button" className="secondary-button" onClick={handleReset}>
              Reset
            </button>
          </div>
        </form>
      </div>

      <div className="summary-grid section-gap">
        <div className="summary-card">
          <h3>Total Urgent Referrals</h3>
          <p className="kpi-value">{urgentQuery.data?.summary.totalUrgentReferrals ?? '—'}</p>
          <p className="muted">Timezone: {urgentQuery.data?.organisationTimezone ?? '...'}</p>
        </div>
        <div className="summary-card">
          <h3>Total Referrals (By Specialty)</h3>
          <p className="kpi-value">{specialtyQuery.data?.totalReferrals ?? '—'}</p>
          <p className="muted">Filtered period volume</p>
        </div>
        <div className="summary-card">
          <h3>Average Days Received to Booked</h3>
          <p className="kpi-value">
            {bookingTimeQuery.data
              ? `${String(bookingTimeQuery.data.overallAverageDaysToBooked)} days`
              : '—'}
          </p>
          <p className="muted">
            Booked referrals: {bookingTimeQuery.data?.totalBookedReferrals ?? 0}
          </p>
        </div>
      </div>

      <div className="summary-card section-gap">
        <h2>Urgent Referrals by Month</h2>
        {urgentQuery.isLoading ? <p className="muted">Loading urgent referrals report...</p> : null}
        {urgentQuery.isError ? (
          <div className="form-alert" role="alert">
            {extractApiErrorMessage(urgentQuery.error, 'Failed to load urgent referrals report.')}
          </div>
        ) : null}
        {urgentQuery.data ? (
          <>
            <p className="muted">{urgentQuery.data.metricLimitation}</p>
            {urgentQuery.data.months.length === 0 ? (
              <p className="muted">No urgent referrals found in the selected period.</p>
            ) : (
              <>
                <div className="chart-bars" aria-label="Urgent referrals monthly bar chart">
                  {urgentQuery.data.months.map((row) => {
                    const heightPct = Math.round(
                      (row.totalUrgentReferrals / maxUrgentMonthCount) * 100,
                    );
                    return (
                      <div key={row.month} className="chart-bar-item">
                        <div className="chart-bar-track">
                          <div
                            className="chart-bar-fill"
                            style={{ height: `${String(Math.max(8, heightPct))}%` }}
                            title={`${row.month}: ${String(row.totalUrgentReferrals)} urgent referrals`}
                          />
                        </div>
                        <span className="chart-bar-value">{row.totalUrgentReferrals}</span>
                        <span className="chart-bar-label">{row.month}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="table-scroll section-gap-sm">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Total Urgent</th>
                        <th>Seen by Booking Deadline</th>
                        <th>Not Seen by Booking Deadline</th>
                        <th>Awaiting Seen</th>
                        <th>Booked by Deadline</th>
                        <th>Booked Late</th>
                      </tr>
                    </thead>
                    <tbody>
                      {urgentQuery.data.months.map((row) => (
                        <tr key={row.month}>
                          <td>{row.month}</td>
                          <td>{row.totalUrgentReferrals}</td>
                          <td>{row.seenByDeadlineCount}</td>
                          <td>{row.notSeenByDeadlineCount}</td>
                          <td>{row.awaitingSeenCount}</td>
                          <td>{row.bookedByDeadlineCount}</td>
                          <td>{row.bookedLateCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        ) : null}
      </div>

      <div className="two-column-grid section-gap">
        <div className="summary-card">
          <h2>Referrals by Specialty &amp; Month</h2>
          {specialtyQuery.isLoading ? (
            <p className="muted">Loading specialty breakdown...</p>
          ) : null}
          {specialtyQuery.isError ? (
            <div className="form-alert" role="alert">
              {extractApiErrorMessage(specialtyQuery.error, 'Failed to load specialty report.')}
            </div>
          ) : null}
          {specialtyQuery.data && specialtyQuery.data.rows.length === 0 ? (
            <p className="muted">No specialty volume data for the selected date range.</p>
          ) : null}
          {specialtyQuery.data && specialtyQuery.data.rows.length > 0 ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th>Specialty</th>
                    <th>Referrals</th>
                  </tr>
                </thead>
                <tbody>
                  {specialtyQuery.data.rows.map((row) => (
                    <tr key={`${row.month}-${row.specialty}`}>
                      <td>{row.month}</td>
                      <td>{row.specialty}</td>
                      <td>{row.referralCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>

        <div className="summary-card">
          <h2>Average Days from Received to Booked</h2>
          {bookingTimeQuery.isLoading ? <p className="muted">Loading booking metrics...</p> : null}
          {bookingTimeQuery.isError ? (
            <div className="form-alert" role="alert">
              {extractApiErrorMessage(
                bookingTimeQuery.error,
                'Failed to load booking time report.',
              )}
            </div>
          ) : null}
          {bookingTimeQuery.data ? (
            <>
              <p className="muted">{bookingTimeQuery.data.calculationMethod}</p>
              {bookingTimeQuery.data.rows.length === 0 ? (
                <p className="muted">No booked referrals in the selected period.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Specialty</th>
                        <th>Booked Referrals</th>
                        <th>Avg Days to Booked</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookingTimeQuery.data.rows.map((row) => (
                        <tr key={row.specialty}>
                          <td>{row.specialty}</td>
                          <td>{row.bookedCount}</td>
                          <td>{row.averageDaysToBooked}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
