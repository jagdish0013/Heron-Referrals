import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { extractApiErrorMessage } from '../api/client';
import {
  createUserRequest,
  listUsersRequest,
  updateUserRequest,
  updateUserStatusRequest,
} from '../api/users';
import { useAuth } from '../context/AuthContext';
import type { UserRecord, UserRole } from '../types/auth';

const ROLE_OPTIONS: UserRole[] = ['ADMIN', 'CLINICIAN', 'COORDINATOR'];

interface UserFormState {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  role: UserRole;
  timezone: string;
  isActive: boolean;
}

const INITIAL_FORM_STATE: UserFormState = {
  firstName: '',
  lastName: '',
  email: '',
  password: '',
  role: 'CLINICIAN',
  timezone: 'Australia/Sydney',
  isActive: true,
};

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('');

  const [formMode, setFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [formState, setFormState] = useState<UserFormState>(INITIAL_FORM_STATE);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ['users', page, appliedSearch, roleFilter],
    queryFn: () =>
      listUsersRequest({
        page,
        limit: 10,
        search: appliedSearch,
        role: roleFilter,
      }),
  });

  const invalidateUsers = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const createMutation = useMutation({
    mutationFn: createUserRequest,
    onSuccess: async () => {
      await invalidateUsers();
      setFormMode('closed');
      setFormState(INITIAL_FORM_STATE);
      setFormError(null);
    },
    onError: (error) => {
      setFormError(extractApiErrorMessage(error, 'Failed to create user.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Parameters<typeof updateUserRequest>[1];
    }) => updateUserRequest(id, payload),
    onSuccess: async () => {
      await invalidateUsers();
      setFormMode('closed');
      setEditingUser(null);
      setFormError(null);
    },
    onError: (error) => {
      setFormError(extractApiErrorMessage(error, 'Failed to update user.'));
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: number; isActive: boolean }) =>
      updateUserStatusRequest(id, isActive),
    onSuccess: async () => {
      setActionError(null);
      await invalidateUsers();
    },
    onError: (error) => {
      setActionError(extractApiErrorMessage(error, 'Failed to update user status.'));
    },
  });

  const openCreateForm = (): void => {
    setFormMode('create');
    setEditingUser(null);
    setFormState({
      ...INITIAL_FORM_STATE,
      timezone: currentUser?.organisationTimezone ?? 'UTC',
    });
    setFormError(null);
  };

  const openEditForm = (target: UserRecord): void => {
    setFormMode('edit');
    setEditingUser(target);
    setFormState({
      firstName: target.firstName,
      lastName: target.lastName,
      email: target.email,
      password: '',
      role: target.role,
      timezone: target.timezone,
      isActive: target.isActive,
    });
    setFormError(null);
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!formState.firstName.trim() || !formState.lastName.trim() || !formState.email.trim()) {
      setFormError('First name, last name, and email are required.');
      return;
    }

    if (formMode === 'create') {
      if (formState.password.length < 8) {
        setFormError('Password must be at least 8 characters.');
        return;
      }
      createMutation.mutate({
        firstName: formState.firstName.trim(),
        lastName: formState.lastName.trim(),
        email: formState.email.trim().toLowerCase(),
        password: formState.password,
        role: formState.role,
        timezone: formState.timezone.trim(),
        isActive: formState.isActive,
      });
      return;
    }

    if (formMode === 'edit' && editingUser) {
      const isEditingSelf = editingUser.id === currentUser?.id;
      updateMutation.mutate({
        id: editingUser.id,
        payload: {
          firstName: formState.firstName.trim(),
          lastName: formState.lastName.trim(),
          email: formState.email.trim().toLowerCase(),
          timezone: formState.timezone.trim(),
          ...(isEditingSelf ? {} : { role: formState.role }),
        },
      });
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <section className="page-section">
      <div className="dashboard-header">
        <div>
          <h1>Organisation Users</h1>
          <p className="subtitle">Manage users, roles, and access status for your organisation.</p>
        </div>
        <button type="button" className="primary-button" onClick={openCreateForm}>
          Add User
        </button>
      </div>

      {actionError ? (
        <div className="form-alert" role="alert">
          {actionError}
        </div>
      ) : null}

      {formMode !== 'closed' ? (
        <div className="summary-card form-panel">
          <div className="panel-header">
            <h2>{formMode === 'create' ? 'Create User' : `Edit ${editingUser?.email ?? ''}`}</h2>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setFormMode('closed');
                setEditingUser(null);
              }}
            >
              Cancel
            </button>
          </div>

          <form className="grid-form" onSubmit={handleFormSubmit}>
            {formError ? (
              <div className="form-alert full-span" role="alert">
                {formError}
              </div>
            ) : null}

            <div className="form-field">
              <label htmlFor="user-firstName">First Name</label>
              <input
                id="user-firstName"
                type="text"
                value={formState.firstName}
                onChange={(event) => {
                  setFormState((prev) => ({ ...prev, firstName: event.target.value }));
                }}
                disabled={isSaving}
              />
            </div>

            <div className="form-field">
              <label htmlFor="user-lastName">Last Name</label>
              <input
                id="user-lastName"
                type="text"
                value={formState.lastName}
                onChange={(event) => {
                  setFormState((prev) => ({ ...prev, lastName: event.target.value }));
                }}
                disabled={isSaving}
              />
            </div>

            <div className="form-field">
              <label htmlFor="user-email">Email</label>
              <input
                id="user-email"
                type="email"
                value={formState.email}
                onChange={(event) => {
                  setFormState((prev) => ({ ...prev, email: event.target.value }));
                }}
                disabled={isSaving}
              />
            </div>

            {formMode === 'create' ? (
              <div className="form-field">
                <label htmlFor="user-password">Password</label>
                <input
                  id="user-password"
                  type="password"
                  value={formState.password}
                  onChange={(event) => {
                    setFormState((prev) => ({ ...prev, password: event.target.value }));
                  }}
                  disabled={isSaving}
                />
              </div>
            ) : null}

            <div className="form-field">
              <label htmlFor="user-role">Role</label>
              <select
                id="user-role"
                value={formState.role}
                onChange={(event) => {
                  setFormState((prev) => ({ ...prev, role: event.target.value as UserRole }));
                }}
                disabled={isSaving || (formMode === 'edit' && editingUser?.id === currentUser?.id)}
              >
                {ROLE_OPTIONS.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="user-timezone">Timezone</label>
              <input
                id="user-timezone"
                type="text"
                value={formState.timezone}
                onChange={(event) => {
                  setFormState((prev) => ({ ...prev, timezone: event.target.value }));
                }}
                disabled={isSaving}
              />
            </div>

            {formMode === 'create' ? (
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={formState.isActive}
                  onChange={(event) => {
                    setFormState((prev) => ({ ...prev, isActive: event.target.checked }));
                  }}
                  disabled={isSaving}
                />
                <span>Active account</span>
              </label>
            ) : null}

            <div className="full-span">
              <button type="submit" className="primary-button" disabled={isSaving}>
                {isSaving ? 'Saving...' : formMode === 'create' ? 'Create User' : 'Update User'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <div className="summary-card">
        <form className="toolbar" onSubmit={handleSearchSubmit}>
          <input
            type="search"
            placeholder="Search by name or email..."
            aria-label="Search users"
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
            }}
          />
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(event) => {
              setPage(1);
              setRoleFilter(event.target.value as UserRole | '');
            }}
          >
            <option value="">All Roles</option>
            {ROLE_OPTIONS.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
          <button type="submit" className="secondary-button">
            Search
          </button>
        </form>

        {usersQuery.isLoading ? (
          <p className="muted">Loading users...</p>
        ) : usersQuery.isError ? (
          <p className="error-text">
            {extractApiErrorMessage(usersQuery.error, 'Failed to load users.')}
          </p>
        ) : usersQuery.data ? (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Timezone</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {usersQuery.data.data.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="muted">
                        No users matched the current filter.
                      </td>
                    </tr>
                  ) : (
                    usersQuery.data.data.map((row) => {
                      const isSelf = row.id === currentUser?.id;
                      return (
                        <tr key={row.id}>
                          <td>
                            {row.firstName} {row.lastName}
                          </td>
                          <td>{row.email}</td>
                          <td>
                            <span className="role-pill">{row.role}</span>
                          </td>
                          <td>{row.timezone}</td>
                          <td>
                            <span
                              className={`status-pill ${row.isActive ? 'status-up' : 'status-down'}`}
                            >
                              {row.isActive ? 'ACTIVE' : 'INACTIVE'}
                            </span>
                          </td>
                          <td className="actions-cell">
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => {
                                openEditForm(row);
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={isSelf || statusMutation.isPending}
                              onClick={() => {
                                statusMutation.mutate({ id: row.id, isActive: !row.isActive });
                              }}
                            >
                              {row.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <span className="muted">
                Page {usersQuery.data.pagination.page} of {usersQuery.data.pagination.totalPages} (
                {usersQuery.data.pagination.total} total)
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
                  disabled={page >= usersQuery.data.pagination.totalPages}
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
