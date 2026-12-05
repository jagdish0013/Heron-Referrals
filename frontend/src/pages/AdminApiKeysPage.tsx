import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { createApiKeyRequest, listApiKeysRequest, revokeApiKeyRequest } from '../api/adminPhase6';
import { extractApiErrorMessage } from '../api/client';
import type { ApiKeyPermission } from '../types/adminPhase6';

export function AdminApiKeysPage() {
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [permission, setPermission] = useState<ApiKeyPermission>('READ_ONLY');
  const [expiresAtDate, setExpiresAtDate] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const keysQuery = useQuery({
    queryKey: ['admin-api-keys'],
    queryFn: listApiKeysRequest,
  });

  const createMutation = useMutation({
    mutationFn: (payload: { name: string; permission: ApiKeyPermission; expiresAt?: string }) =>
      createApiKeyRequest(payload),
    onSuccess: (result) => {
      setRevealedKey(result.plaintextKey);
      setName('');
      setExpiresAtDate('');
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-api-keys'] });
    },
    onError: (err) => {
      setFormError(extractApiErrorMessage(err, 'Failed to create API key.'));
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (apiKeyId: number) => revokeApiKeyRequest(apiKeyId),
    onSuccess: () => {
      setConfirmRevokeId(null);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-api-keys'] });
    },
    onError: (err) => {
      setFormError(extractApiErrorMessage(err, 'Failed to revoke API key.'));
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setFormError('API key name must be at least 2 characters.');
      return;
    }

    const payload: { name: string; permission: ApiKeyPermission; expiresAt?: string } = {
      name: name.trim(),
      permission,
    };
    if (expiresAtDate) {
      payload.expiresAt = new Date(`${expiresAtDate}T23:59:59.000Z`).toISOString();
    }
    createMutation.mutate(payload);
  };

  return (
    <section className="dashboard">
      <div className="panel-header">
        <div>
          <h1>API Key Management</h1>
          <p className="subtitle">
            Issue scoped API keys for external partner systems. Full secrets are displayed only once
            at creation.
          </p>
        </div>
        <a className="secondary-button link-btn" href="/api/docs" target="_blank" rel="noreferrer">
          View OpenAPI Docs
        </a>
      </div>

      {formError ? (
        <div className="form-alert" role="alert">
          {formError}
        </div>
      ) : null}

      {revealedKey ? (
        <div className="summary-card section-gap" role="status">
          <h2>New API Key Created — Copy Now</h2>
          <p className="muted">
            Store this key securely. It cannot be retrieved again after you leave or dismiss this
            banner.
          </p>
          <div className="actions-cell">
            <code className="secret-display" data-testid="created-api-key">
              {revealedKey}
            </code>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setRevealedKey(null);
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <div className="summary-card section-gap">
        <h2>Create API Key</h2>
        <form className="filter-grid" onSubmit={handleSubmit}>
          <div className="form-field">
            <label htmlFor="api-key-name">Key Name</label>
            <input
              id="api-key-name"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
              placeholder="e.g. Partner PAS Integration"
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="api-key-permission">Permission Scope</label>
            <select
              id="api-key-permission"
              value={permission}
              onChange={(event) => {
                setPermission(event.target.value as ApiKeyPermission);
              }}
            >
              <option value="READ_ONLY">READ_ONLY (List &amp; Read Referrals)</option>
              <option value="READ_WRITE">READ_WRITE (Read, Upload PDF, Mark Seen)</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="api-key-expiry">Expiry Date (Optional UTC)</label>
            <input
              id="api-key-expiry"
              type="date"
              value={expiresAtDate}
              onChange={(event) => {
                setExpiresAtDate(event.target.value);
              }}
            />
          </div>

          <div className="form-field align-end">
            <button type="submit" className="primary-button" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating...' : 'Create API Key'}
            </button>
          </div>
        </form>
      </div>

      <div className="summary-card section-gap">
        <h2>Organisation API Keys</h2>
        {keysQuery.isLoading ? <p className="muted">Loading API keys...</p> : null}
        {keysQuery.isError ? (
          <div className="form-alert" role="alert">
            {extractApiErrorMessage(keysQuery.error, 'Unable to load API keys.')}
          </div>
        ) : null}
        {keysQuery.data && keysQuery.data.length === 0 ? (
          <p className="muted">No API keys have been issued for this organisation yet.</p>
        ) : null}
        {keysQuery.data && keysQuery.data.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Prefix</th>
                  <th>Permission</th>
                  <th>Status</th>
                  <th>Last Used</th>
                  <th>Expires</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {keysQuery.data.map((key) => (
                  <tr key={key.id}>
                    <td>{key.name}</td>
                    <td>
                      <code>{key.keyPrefix}...</code>
                    </td>
                    <td>
                      <span className="role-pill">{key.permission}</span>
                    </td>
                    <td>
                      <span className={`status-pill ${key.isActive ? 'status-up' : 'status-down'}`}>
                        {key.revokedAt ? 'REVOKED' : key.isActive ? 'ACTIVE' : 'EXPIRED'}
                      </span>
                    </td>
                    <td>{key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleString() : 'Never'}</td>
                    <td>
                      {key.expiresAt ? new Date(key.expiresAt).toLocaleDateString() : 'No expiry'}
                    </td>
                    <td>{new Date(key.createdAt).toLocaleDateString()}</td>
                    <td>
                      {key.isActive ? (
                        confirmRevokeId === key.id ? (
                          <div className="actions-cell">
                            <button
                              type="button"
                              className="primary-button"
                              disabled={revokeMutation.isPending}
                              onClick={() => {
                                revokeMutation.mutate(key.id);
                              }}
                            >
                              Confirm Revoke
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => {
                                setConfirmRevokeId(null);
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => {
                              setConfirmRevokeId(key.id);
                            }}
                          >
                            Revoke
                          </button>
                        )
                      ) : (
                        <span className="muted">—</span>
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
