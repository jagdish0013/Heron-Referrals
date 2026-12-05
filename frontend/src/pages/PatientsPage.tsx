import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { extractApiErrorMessage } from '../api/client';
import { createPatientRequest, listPatientsRequest, updatePatientRequest } from '../api/patients';
import type { PatientRecord } from '../types/referral';

interface PatientFormState {
  fullName: string;
  dateOfBirth: string;
  mrn: string;
}

const INITIAL_PATIENT_FORM: PatientFormState = {
  fullName: '',
  dateOfBirth: '',
  mrn: '',
};

export function PatientsPage() {
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [hasMrnFilter, setHasMrnFilter] = useState<'' | 'true' | 'false'>('');

  const [formMode, setFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingPatient, setEditingPatient] = useState<PatientRecord | null>(null);
  const [formState, setFormState] = useState<PatientFormState>(INITIAL_PATIENT_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const patientsQuery = useQuery({
    queryKey: ['patients', page, appliedSearch, hasMrnFilter],
    queryFn: () =>
      listPatientsRequest({
        page,
        limit: 10,
        search: appliedSearch,
        hasMrn: hasMrnFilter,
      }),
  });

  const invalidatePatients = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['patients'] });
  };

  const createMutation = useMutation({
    mutationFn: createPatientRequest,
    onSuccess: async () => {
      await invalidatePatients();
      setFormMode('closed');
      setFormState(INITIAL_PATIENT_FORM);
      setFormError(null);
    },
    onError: (error) => {
      setFormError(extractApiErrorMessage(error, 'Failed to create patient.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Parameters<typeof updatePatientRequest>[1];
    }) => updatePatientRequest(id, payload),
    onSuccess: async () => {
      await invalidatePatients();
      setFormMode('closed');
      setEditingPatient(null);
      setFormError(null);
    },
    onError: (error) => {
      setFormError(extractApiErrorMessage(error, 'Failed to update patient.'));
    },
  });

  const openCreateForm = (): void => {
    setFormMode('create');
    setEditingPatient(null);
    setFormState(INITIAL_PATIENT_FORM);
    setFormError(null);
  };

  const openEditForm = (patient: PatientRecord): void => {
    setFormMode('edit');
    setEditingPatient(patient);
    setFormState({
      fullName: patient.fullName,
      dateOfBirth: patient.dateOfBirth,
      mrn: patient.mrn ?? '',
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
    if (!formState.fullName.trim() || !formState.dateOfBirth) {
      setFormError('Full name and date of birth are required.');
      return;
    }

    const mrnValue = formState.mrn.trim();
    if (formMode === 'create') {
      createMutation.mutate({
        fullName: formState.fullName.trim(),
        dateOfBirth: formState.dateOfBirth,
        mrn: mrnValue.length > 0 ? mrnValue : null,
      });
      return;
    }

    if (formMode === 'edit' && editingPatient) {
      updateMutation.mutate({
        id: editingPatient.id,
        payload: {
          fullName: formState.fullName.trim(),
          dateOfBirth: formState.dateOfBirth,
          mrn: mrnValue.length > 0 ? mrnValue : null,
        },
      });
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <section className="page-section">
      <div className="dashboard-header">
        <div>
          <h1>Patients</h1>
          <p className="subtitle">
            Manage organisation-scoped patient records, MRNs, and demographic details.
          </p>
        </div>
        <button type="button" className="primary-button" onClick={openCreateForm}>
          Add Patient
        </button>
      </div>

      {formMode !== 'closed' ? (
        <div className="summary-card form-panel">
          <div className="panel-header">
            <h2>
              {formMode === 'create' ? 'Create Patient' : `Edit ${editingPatient?.fullName ?? ''}`}
            </h2>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setFormMode('closed');
                setEditingPatient(null);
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
              <label htmlFor="patient-fullName">Full Name</label>
              <input
                id="patient-fullName"
                type="text"
                value={formState.fullName}
                onChange={(event) => {
                  setFormState((prev) => ({ ...prev, fullName: event.target.value }));
                }}
                disabled={isSaving}
              />
            </div>

            <div className="form-field">
              <label htmlFor="patient-dob">Date of Birth</label>
              <input
                id="patient-dob"
                type="date"
                value={formState.dateOfBirth}
                onChange={(event) => {
                  setFormState((prev) => ({ ...prev, dateOfBirth: event.target.value }));
                }}
                disabled={isSaving}
              />
            </div>

            <div className="form-field">
              <label htmlFor="patient-mrn">MRN (Optional)</label>
              <input
                id="patient-mrn"
                type="text"
                placeholder="e.g. HR-204811"
                value={formState.mrn}
                onChange={(event) => {
                  setFormState((prev) => ({ ...prev, mrn: event.target.value }));
                }}
                disabled={isSaving}
              />
            </div>

            <div className="full-span">
              <button type="submit" className="primary-button" disabled={isSaving}>
                {isSaving
                  ? 'Saving...'
                  : formMode === 'create'
                    ? 'Create Patient'
                    : 'Update Patient'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <div className="summary-card">
        <form className="toolbar" onSubmit={handleSearchSubmit}>
          <input
            type="search"
            placeholder="Search by patient name or MRN..."
            aria-label="Search patients"
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
            }}
          />
          <select
            aria-label="Filter by MRN"
            value={hasMrnFilter}
            onChange={(event) => {
              setPage(1);
              setHasMrnFilter(event.target.value as '' | 'true' | 'false');
            }}
          >
            <option value="">All Patients</option>
            <option value="true">With MRN</option>
            <option value="false">Without MRN</option>
          </select>
          <button type="submit" className="secondary-button">
            Search
          </button>
        </form>

        {patientsQuery.isLoading ? (
          <p className="muted">Loading patients...</p>
        ) : patientsQuery.isError ? (
          <p className="error-text">
            {extractApiErrorMessage(patientsQuery.error, 'Failed to load patients.')}
          </p>
        ) : patientsQuery.data ? (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Full Name</th>
                    <th>Normalized Name</th>
                    <th>Date of Birth</th>
                    <th>MRN</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {patientsQuery.data.data.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="muted">
                        No patients matched the current filter.
                      </td>
                    </tr>
                  ) : (
                    patientsQuery.data.data.map((patient) => (
                      <tr key={patient.id}>
                        <td>{patient.fullName}</td>
                        <td className="muted">{patient.normalizedFullName}</td>
                        <td>{patient.dateOfBirth}</td>
                        <td>{patient.mrn ?? '—'}</td>
                        <td>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => {
                              openEditForm(patient);
                            }}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <span className="muted">
                Page {patientsQuery.data.pagination.page} of{' '}
                {patientsQuery.data.pagination.totalPages} ({patientsQuery.data.pagination.total}{' '}
                total)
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
                  disabled={page >= patientsQuery.data.pagination.totalPages}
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
