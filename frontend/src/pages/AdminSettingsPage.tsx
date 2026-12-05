import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';

import { extractApiErrorMessage } from '../api/client';
import { fetchOrganisationRequest, updateOrganisationRequest } from '../api/organisation';

export function AdminSettingsPage() {
  const queryClient = useQueryClient();

  const orgQuery = useQuery({
    queryKey: ['organisation'],
    queryFn: fetchOrganisationRequest,
  });

  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [urgentDeadlineHours, setUrgentDeadlineHours] = useState('48');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  useEffect(() => {
    if (orgQuery.data) {
      setName(orgQuery.data.name);
      setTimezone(orgQuery.data.timezone);
      setUrgentDeadlineHours(String(orgQuery.data.urgentDeadlineHours));
    }
  }, [orgQuery.data]);

  const updateMutation = useMutation({
    mutationFn: updateOrganisationRequest,
    onSuccess: async (updated) => {
      queryClient.setQueryData(['organisation'], updated);
      await queryClient.invalidateQueries({ queryKey: ['organisation'] });
      setFeedback({ type: 'success', message: 'Organisation settings saved.' });
    },
    onError: (error) => {
      setFeedback({
        type: 'error',
        message: extractApiErrorMessage(error, 'Failed to update organisation settings.'),
      });
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const hours = Number(urgentDeadlineHours);
    if (!name.trim() || !timezone.trim() || !Number.isInteger(hours) || hours < 1 || hours > 720) {
      setFeedback({
        type: 'error',
        message: 'Provide a valid organisation name, IANA timezone, and deadline (1–720 hours).',
      });
      return;
    }

    setFeedback(null);
    updateMutation.mutate({
      name: name.trim(),
      timezone: timezone.trim(),
      urgentDeadlineHours: hours,
    });
  };

  return (
    <section className="page-section">
      <h1>Organisation Settings</h1>
      <p className="subtitle">Configure clinic defaults, timezone, and urgent referral SLA.</p>

      <div className="summary-card">
        {orgQuery.isLoading ? (
          <p className="muted">Loading organisation settings...</p>
        ) : orgQuery.isError ? (
          <p className="error-text">
            {extractApiErrorMessage(orgQuery.error, 'Failed to load organisation settings.')}
          </p>
        ) : orgQuery.data ? (
          <form className="stack-form" onSubmit={handleSubmit}>
            {feedback ? (
              <div
                className={feedback.type === 'error' ? 'form-alert' : 'form-success'}
                role="status"
              >
                {feedback.message}
              </div>
            ) : null}

            <div className="form-field">
              <label htmlFor="org-slug">Organisation Identifier (Read-Only)</label>
              <input id="org-slug" type="text" value={orgQuery.data.slug} disabled />
            </div>

            <div className="form-field">
              <label htmlFor="org-name">Organisation Name</label>
              <input
                id="org-name"
                type="text"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
                disabled={updateMutation.isPending}
              />
            </div>

            <div className="form-field">
              <label htmlFor="org-timezone">Timezone (IANA)</label>
              <input
                id="org-timezone"
                type="text"
                value={timezone}
                onChange={(event) => {
                  setTimezone(event.target.value);
                }}
                disabled={updateMutation.isPending}
              />
            </div>

            <div className="form-field">
              <label htmlFor="org-deadline">Urgent Referral Deadline (Business Hours)</label>
              <input
                id="org-deadline"
                type="number"
                min={1}
                max={720}
                value={urgentDeadlineHours}
                onChange={(event) => {
                  setUrgentDeadlineHours(event.target.value);
                }}
                disabled={updateMutation.isPending}
              />
            </div>

            <button type="submit" className="primary-button" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Settings'}
            </button>
          </form>
        ) : null}
      </div>
    </section>
  );
}
