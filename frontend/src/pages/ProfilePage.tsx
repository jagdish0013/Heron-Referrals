import { useState, type FormEvent } from 'react';

import { updateProfileRequest } from '../api/auth';
import { extractApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function ProfilePage() {
  const { user, updateUserState } = useAuth();

  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [timezone, setTimezone] = useState(user?.userTimezone ?? 'UTC');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [isSaving, setIsSaving] = useState(false);

  if (!user) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !timezone.trim()) {
      setFeedback({ type: 'error', message: 'First name, last name, and timezone are required.' });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      const updated = await updateProfileRequest({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        timezone: timezone.trim(),
      });
      updateUserState(updated);
      setFeedback({ type: 'success', message: 'Profile updated successfully.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: extractApiErrorMessage(error, 'Failed to update profile.'),
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="page-section">
      <h1>My Profile</h1>
      <p className="subtitle">Manage your personal details and timezone preferences.</p>

      <div className="two-column-grid">
        <div className="summary-card">
          <h2>Account Information</h2>
          <dl className="meta-list">
            <div>
              <dt>Email</dt>
              <dd>{user.email}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd>{user.role}</dd>
            </div>
            <div>
              <dt>Organisation</dt>
              <dd>{user.organisationName}</dd>
            </div>
            <div>
              <dt>Organisation Slug</dt>
              <dd>{user.organisationSlug}</dd>
            </div>
            <div>
              <dt>Organisation Timezone</dt>
              <dd>{user.organisationTimezone}</dd>
            </div>
          </dl>
        </div>

        <div className="summary-card">
          <h2>Update Profile</h2>
          <form
            className="stack-form"
            onSubmit={(event) => {
              void handleSubmit(event);
            }}
          >
            {feedback ? (
              <div
                className={feedback.type === 'error' ? 'form-alert' : 'form-success'}
                role="status"
              >
                {feedback.message}
              </div>
            ) : null}

            <div className="form-field">
              <label htmlFor="profile-firstName">First Name</label>
              <input
                id="profile-firstName"
                type="text"
                value={firstName}
                onChange={(event) => {
                  setFirstName(event.target.value);
                }}
                disabled={isSaving}
              />
            </div>

            <div className="form-field">
              <label htmlFor="profile-lastName">Last Name</label>
              <input
                id="profile-lastName"
                type="text"
                value={lastName}
                onChange={(event) => {
                  setLastName(event.target.value);
                }}
                disabled={isSaving}
              />
            </div>

            <div className="form-field">
              <label htmlFor="profile-timezone">Timezone (IANA)</label>
              <input
                id="profile-timezone"
                type="text"
                value={timezone}
                onChange={(event) => {
                  setTimezone(event.target.value);
                }}
                disabled={isSaving}
              />
            </div>

            <button type="submit" className="primary-button" disabled={isSaving}>
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
