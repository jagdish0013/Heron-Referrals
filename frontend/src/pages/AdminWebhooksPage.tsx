import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import {
  createWebhookRequest,
  deleteWebhookRequest,
  listWebhookDeliveriesRequest,
  listWebhooksRequest,
  retryWebhookDeliveryRequest,
  rotateWebhookSecretRequest,
  updateWebhookRequest,
} from '../api/adminPhase6';
import { extractApiErrorMessage } from '../api/client';
import type { WebhookEventType } from '../types/adminPhase6';

const AVAILABLE_EVENTS: WebhookEventType[] = [
  'referral.status_changed',
  'referral.triaged',
  'referral.booked',
];

export function AdminWebhooksPage() {
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<WebhookEventType[]>([
    'referral.status_changed',
    'referral.triaged',
    'referral.booked',
  ]);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [confirmRotateId, setConfirmRotateId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const webhooksQuery = useQuery({
    queryKey: ['admin-webhooks'],
    queryFn: listWebhooksRequest,
  });

  const deliveriesQuery = useQuery({
    queryKey: ['admin-webhook-deliveries'],
    queryFn: () => listWebhookDeliveriesRequest({ limit: 50 }),
  });

  const invalidateAll = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['admin-webhooks'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-webhook-deliveries'] });
  };

  const createMutation = useMutation({
    mutationFn: (payload: Parameters<typeof createWebhookRequest>[0]) =>
      createWebhookRequest(payload),
    onSuccess: (res) => {
      setRevealedSecret(res.signingSecret);
      setName('');
      setTargetUrl('');
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to create webhook subscription.'));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isEnabled }: { id: number; isEnabled: boolean }) =>
      updateWebhookRequest(id, { isEnabled }),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to update webhook status.'));
    },
  });

  const rotateMutation = useMutation({
    mutationFn: (id: number) => rotateWebhookSecretRequest(id),
    onSuccess: (res) => {
      setRevealedSecret(res.signingSecret);
      setConfirmRotateId(null);
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to rotate signing secret.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteWebhookRequest(id),
    onSuccess: () => {
      setConfirmDeleteId(null);
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to delete webhook subscription.'));
    },
  });

  const retryMutation = useMutation({
    mutationFn: (deliveryId: number) => retryWebhookDeliveryRequest(deliveryId),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to schedule manual retry.'));
    },
  });

  const toggleEventSelection = (eventType: WebhookEventType): void => {
    setSelectedEvents((prev) =>
      prev.includes(eventType) ? prev.filter((item) => item !== eventType) : [...prev, eventType],
    );
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!name.trim() || !targetUrl.trim() || selectedEvents.length === 0) {
      setErrorMsg('Provide a name, destination URL, and at least one subscribed event.');
      return;
    }

    createMutation.mutate({
      name: name.trim(),
      targetUrl: targetUrl.trim(),
      events: selectedEvents,
      isEnabled: true,
    });
  };

  return (
    <section className="dashboard">
      <h1>Webhook Management</h1>
      <p className="subtitle">
        Configure SSRF-validated webhook endpoints signed with HMAC-SHA256 and inspect delivery
        attempts.
      </p>

      {errorMsg ? (
        <div className="form-alert" role="alert">
          {errorMsg}
        </div>
      ) : null}

      {revealedSecret ? (
        <div className="summary-card section-gap" role="status">
          <h2>Webhook Signing Secret — Copy Now</h2>
          <p className="muted">
            Verify <code>X-Heron-Signature</code>{' '}
            (`v1=HMAC_SHA256(&quot;&#123;X-Heron-Timestamp&#125;.&#123;rawBody&#125;&quot;,
            secret)`) using this secret. It will not be shown again.
          </p>
          <div className="actions-cell">
            <code className="secret-display" data-testid="revealed-webhook-secret">
              {revealedSecret}
            </code>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setRevealedSecret(null);
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <div className="summary-card section-gap">
        <h2>Create Webhook Subscription</h2>
        <form className="stack-form" onSubmit={handleSubmit}>
          <div className="filter-grid">
            <div className="form-field">
              <label htmlFor="webhook-name">Subscription Name</label>
              <input
                id="webhook-name"
                type="text"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
                placeholder="e.g. Clinic Integration Receiver"
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="webhook-url">Destination URL</label>
              <input
                id="webhook-url"
                type="url"
                value={targetUrl}
                onChange={(event) => {
                  setTargetUrl(event.target.value);
                }}
                placeholder="https://partner.example.com/webhooks/heron"
                required
              />
            </div>
          </div>

          <div className="form-field">
            <span>Subscribed Events</span>
            <div className="actions-cell">
              {AVAILABLE_EVENTS.map((ev) => (
                <label key={ev} className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={selectedEvents.includes(ev)}
                    onChange={() => {
                      toggleEventSelection(ev);
                    }}
                  />
                  <span>{ev}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <button type="submit" className="primary-button" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating...' : 'Create Webhook'}
            </button>
          </div>
        </form>
      </div>

      <div className="summary-card section-gap">
        <h2>Configured Subscriptions</h2>
        {webhooksQuery.isLoading ? <p className="muted">Loading webhooks...</p> : null}
        {webhooksQuery.isError ? (
          <div className="form-alert" role="alert">
            {extractApiErrorMessage(webhooksQuery.error, 'Unable to load webhooks.')}
          </div>
        ) : null}
        {webhooksQuery.data && webhooksQuery.data.length === 0 ? (
          <p className="muted">No webhook subscriptions configured yet.</p>
        ) : null}
        {webhooksQuery.data && webhooksQuery.data.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Destination URL</th>
                  <th>Events</th>
                  <th>Status</th>
                  <th>Last Delivery</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {webhooksQuery.data.map((sub) => (
                  <tr key={sub.id}>
                    <td>{sub.name}</td>
                    <td>
                      <code>{sub.targetUrl}</code>
                    </td>
                    <td>{sub.events.join(', ')}</td>
                    <td>
                      <span
                        className={`status-pill ${sub.isEnabled ? 'status-up' : 'status-down'}`}
                      >
                        {sub.isEnabled ? 'ENABLED' : 'DISABLED'}
                      </span>
                    </td>
                    <td>
                      {sub.lastDeliveryAt ? new Date(sub.lastDeliveryAt).toLocaleString() : 'Never'}
                    </td>
                    <td>
                      <div className="actions-cell">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            toggleMutation.mutate({ id: sub.id, isEnabled: !sub.isEnabled });
                          }}
                        >
                          {sub.isEnabled ? 'Disable' : 'Enable'}
                        </button>

                        {confirmRotateId === sub.id ? (
                          <>
                            <button
                              type="button"
                              className="primary-button"
                              onClick={() => {
                                rotateMutation.mutate(sub.id);
                              }}
                            >
                              Confirm Rotate
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => {
                                setConfirmRotateId(null);
                              }}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => {
                              setConfirmRotateId(sub.id);
                            }}
                          >
                            Rotate Secret
                          </button>
                        )}

                        {confirmDeleteId === sub.id ? (
                          <>
                            <button
                              type="button"
                              className="primary-button"
                              onClick={() => {
                                deleteMutation.mutate(sub.id);
                              }}
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                              }}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => {
                              setConfirmDeleteId(sub.id);
                            }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      <div className="summary-card section-gap">
        <h2>Webhook Delivery Log</h2>
        {deliveriesQuery.isLoading ? <p className="muted">Loading delivery history...</p> : null}
        {deliveriesQuery.data && deliveriesQuery.data.length === 0 ? (
          <p className="muted">No webhook deliveries recorded yet.</p>
        ) : null}
        {deliveriesQuery.data && deliveriesQuery.data.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Subscription</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>HTTP Status</th>
                  <th>Last Attempt</th>
                  <th>Next Retry</th>
                  <th>Error Summary</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {deliveriesQuery.data.map((delivery) => (
                  <tr key={delivery.id}>
                    <td>{delivery.eventType ?? '—'}</td>
                    <td>{delivery.subscriptionName ?? delivery.webhookSubscriptionId}</td>
                    <td>
                      <span
                        className={`status-pill ${
                          delivery.status === 'DELIVERED'
                            ? 'status-up'
                            : delivery.status === 'DEAD_LETTER' || delivery.status === 'FAILED'
                              ? 'status-down'
                              : 'status-pending'
                        }`}
                      >
                        {delivery.status}
                      </span>
                    </td>
                    <td>
                      {delivery.attemptCount}/{delivery.maxAttempts}
                    </td>
                    <td>{delivery.responseStatusCode ?? '—'}</td>
                    <td>
                      {delivery.lastAttemptAt
                        ? new Date(delivery.lastAttemptAt).toLocaleString()
                        : '—'}
                    </td>
                    <td>
                      {delivery.nextRetryAt ? new Date(delivery.nextRetryAt).toLocaleString() : '—'}
                    </td>
                    <td>{delivery.errorSummary ?? '—'}</td>
                    <td>
                      {delivery.status === 'FAILED' || delivery.status === 'DEAD_LETTER' ? (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={retryMutation.isPending}
                          onClick={() => {
                            retryMutation.mutate(delivery.id);
                          }}
                        >
                          Retry
                        </button>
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
