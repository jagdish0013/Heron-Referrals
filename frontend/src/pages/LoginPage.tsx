import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';

import { extractApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

interface LocationState {
  from?: {
    pathname?: string;
  };
}

export function LoginPage() {
  const { isAuthenticated, isInitializing, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [organisationSlug, setOrganisationSlug] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (isInitializing) {
    return (
      <div className="status-screen">
        <p className="muted">Checking active session...</p>
      </div>
    );
  }

  if (isAuthenticated) {
    const state = location.state as LocationState | null;
    const target = state?.from?.pathname ?? '/dashboard';
    return <Navigate to={target} replace />;
  }

  const validateForm = (): string | null => {
    if (!organisationSlug.trim()) {
      return 'Organisation identifier is required.';
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return 'Please enter a valid email address.';
    }
    if (!password) {
      return 'Password is required.';
    }
    return null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const validationError = validateForm();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await login({
        organisationSlug: organisationSlug.trim().toLowerCase(),
        email: email.trim().toLowerCase(),
        password,
      });
      const state = location.state as LocationState | null;
      const target = state?.from?.pathname ?? '/dashboard';
      void navigate(target, { replace: true });
    } catch (error) {
      setErrorMessage(extractApiErrorMessage(error, 'Sign-in failed. Please verify your details.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="auth-container">
      <div className="auth-card">
        <h1>Sign in to Heron Referrals</h1>
        <p className="subtitle">
          Enter your clinic organisation identifier and account credentials.
        </p>

        <form
          className="auth-form"
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
          noValidate
        >
          {errorMessage ? (
            <div className="form-alert" role="alert">
              {errorMessage}
            </div>
          ) : null}

          <div className="form-field">
            <label htmlFor="organisationSlug">Organisation Identifier</label>
            <input
              id="organisationSlug"
              name="organisationSlug"
              type="text"
              autoComplete="organization"
              placeholder="e.g. heron-clinic"
              value={organisationSlug}
              onChange={(event) => {
                setOrganisationSlug(event.target.value);
              }}
              disabled={isSubmitting}
            />
          </div>

          <div className="form-field">
            <label htmlFor="email">Email Address</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="coordinator.heron.a@yopmail.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
              disabled={isSubmitting}
            />
          </div>

          <div className="form-field">
            <label htmlFor="password">Password</label>
            <div className="password-input-row">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                }}
                disabled={isSubmitting}
              />
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setShowPassword((prev) => !prev);
                }}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <button type="submit" className="primary-button" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </section>
  );
}
