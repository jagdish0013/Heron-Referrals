import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { listAuditLogsRequest } from '../api/adminPhase6';
import { extractApiErrorMessage } from '../api/client';
import type { AuditActorType, AuditEntityType, AuditLogRecord } from '../types/adminPhase6';

const ENTITY_TYPES: AuditEntityType[] = [
  'REFERRAL',
  'PATIENT',
  'TRIAGE_RULE',
  'API_KEY',
  'WEBHOOK',
  'TRIAGE_NOTE',
];

const ACTOR_TYPES: AuditActorType[] = ['USER', 'API_KEY', 'SYSTEM'];

function formatActorLabel(entry: AuditLogRecord): string {
  if (entry.actorType === 'SYSTEM') {
    return 'SYSTEM';
  }
  if (entry.actorType === 'API_KEY') {
    return entry.actorApiKey
      ? `API Key: ${entry.actorApiKey.name} (${entry.actorApiKey.keyPrefix})`
      : `API Key (#${entry.actorApiKeyId !== null ? String(entry.actorApiKeyId) : 'unknown'})`;
  }
  return entry.actorUser
    ? `${entry.actorUser.fullName} (${entry.actorUser.role})`
    : `User (#${entry.actorUserId !== null ? String(entry.actorUserId) : 'unknown'})`;
}

export function AdminAuditLogsPage() {
  const [entityType, setEntityType] = useState<AuditEntityType | ''>('');
  const [actorType, setActorType] = useState<AuditActorType | ''>('');
  const [action, setAction] = useState('');
  const [entityId, setEntityId] = useState('');
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [activeCursor, setActiveCursor] = useState<string | undefined>(undefined);
  const [selectedEntry, setSelectedEntry] = useState<AuditLogRecord | null>(null);

  const [appliedFilters, setAppliedFilters] = useState<{
    entityType: AuditEntityType | '';
    actorType: AuditActorType | '';
    action: string;
    entityId: string;
  }>({
    entityType: '',
    actorType: '',
    action: '',
    entityId: '',
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit-logs', appliedFilters, activeCursor],
    queryFn: () =>
      listAuditLogsRequest({
        entityType: appliedFilters.entityType,
        actorType: appliedFilters.actorType,
        action: appliedFilters.action,
        entityId: appliedFilters.entityId,
        cursor: activeCursor,
        limit: 25,
      }),
  });

  const handleApply = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setCursorStack([]);
    setActiveCursor(undefined);
    setAppliedFilters({ entityType, actorType, action, entityId });
  };

  const handleReset = (): void => {
    setEntityType('');
    setActorType('');
    setAction('');
    setEntityId('');
    setCursorStack([]);
    setActiveCursor(undefined);
    setAppliedFilters({ entityType: '', actorType: '', action: '', entityId: '' });
  };

  return (
    <section className="dashboard">
      <h1>Audit History</h1>
      <p className="subtitle">
        Immutable organisation audit trail covering referrals, patients, triage rules, API keys,
        webhooks, and triage-note access events.
      </p>

      <div className="summary-card section-gap">
        <form className="filter-grid" onSubmit={handleApply}>
          <div className="form-field">
            <label htmlFor="audit-entity-type">Entity Type</label>
            <select
              id="audit-entity-type"
              value={entityType}
              onChange={(event) => {
                setEntityType(event.target.value as AuditEntityType | '');
              }}
            >
              <option value="">All Entities</option>
              {ENTITY_TYPES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="audit-actor-type">Actor Type</label>
            <select
              id="audit-actor-type"
              value={actorType}
              onChange={(event) => {
                setActorType(event.target.value as AuditActorType | '');
              }}
            >
              <option value="">All Actors</option>
              {ACTOR_TYPES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="audit-action">Action</label>
            <input
              id="audit-action"
              type="text"
              value={action}
              onChange={(event) => {
                setAction(event.target.value);
              }}
              placeholder="e.g. ACCESSED, BOOKED, CREATED"
            />
          </div>

          <div className="form-field">
            <label htmlFor="audit-entity-id">Entity ID</label>
            <input
              id="audit-entity-id"
              type="text"
              value={entityId}
              onChange={(event) => {
                setEntityId(event.target.value);
              }}
              placeholder="Optional ID (e.g. 12)"
            />
          </div>

          <div className="actions-cell align-end">
            <button type="submit" className="primary-button">
              Filter Logs
            </button>
            <button type="button" className="secondary-button" onClick={handleReset}>
              Reset
            </button>
          </div>
        </form>
      </div>

      <div className="summary-card section-gap">
        {auditQuery.isLoading ? <p className="muted">Loading audit logs...</p> : null}
        {auditQuery.isError ? (
          <div className="form-alert" role="alert">
            {extractApiErrorMessage(auditQuery.error, 'Unable to load audit logs.')}
          </div>
        ) : null}
        {auditQuery.data && auditQuery.data.data.length === 0 ? (
          <p className="muted">No audit log records match the current filters.</p>
        ) : null}
        {auditQuery.data && auditQuery.data.data.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Entity Type</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Entity ID</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditQuery.data.data.map((entry) => (
                    <tr key={entry.id}>
                      <td>{new Date(entry.createdAt).toLocaleString()}</td>
                      <td>
                        <span className="role-pill">{entry.entityType}</span>
                      </td>
                      <td>{entry.action}</td>
                      <td>{formatActorLabel(entry)}</td>
                      <td>
                        <code>#{entry.entityId}</code>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            setSelectedEntry(entry);
                          }}
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="toolbar section-gap-sm">
              <button
                type="button"
                className="secondary-button"
                disabled={cursorStack.length === 0}
                onClick={() => {
                  const prevStack = [...cursorStack];
                  const prev = prevStack.pop();
                  setCursorStack(prevStack);
                  setActiveCursor(prev);
                }}
              >
                Previous Page
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={
                  !auditQuery.data.pagination.hasMore || !auditQuery.data.pagination.nextCursor
                }
                onClick={() => {
                  const next = auditQuery.data.pagination.nextCursor;
                  if (next) {
                    setCursorStack((prev) => [...prev, activeCursor ?? '']);
                    setActiveCursor(next);
                  }
                }}
              >
                Next Page
              </button>
            </div>
          </>
        ) : null}
      </div>

      {selectedEntry ? (
        <div className="summary-card section-gap">
          <div className="panel-header">
            <h2>
              Audit Entry Detail: {selectedEntry.entityType} / {selectedEntry.action}
            </h2>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setSelectedEntry(null);
              }}
            >
              Close
            </button>
          </div>
          <p className="muted">
            Actor: {formatActorLabel(selectedEntry)} | Entity ID:{' '}
            <code>{selectedEntry.entityId}</code>
          </p>
          <div className="two-column-grid section-gap-sm">
            <div>
              <h3>Before</h3>
              <pre className="json-preview">
                {JSON.stringify(selectedEntry.beforeData ?? {}, null, 2)}
              </pre>
            </div>
            <div>
              <h3>After</h3>
              <pre className="json-preview">
                {JSON.stringify(selectedEntry.afterData ?? {}, null, 2)}
              </pre>
            </div>
          </div>
          {selectedEntry.metadata ? (
            <div className="section-gap-sm">
              <h3>Metadata</h3>
              <pre className="json-preview">{JSON.stringify(selectedEntry.metadata, null, 2)}</pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
