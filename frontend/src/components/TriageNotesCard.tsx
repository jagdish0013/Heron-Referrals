import type { TriageNote } from '../types/referral';

interface TriageNotesCardProps {
  notes: TriageNote[];
  isLoading: boolean;
  noteContent: string;
  noteError: string | null;
  isSaving: boolean;
  inputId: string;
  onContentChange: (value: string) => void;
  onSubmit: (trimmedContent: string) => void;
  onValidationError: (message: string) => void;
}

export function TriageNotesCard({
  notes,
  isLoading,
  noteContent,
  noteError,
  isSaving,
  inputId,
  onContentChange,
  onSubmit,
  onValidationError,
}: TriageNotesCardProps) {
  return (
    <div className="summary-card">
      <h2>Clinical Triage Notes (Clinician &amp; Admin Only)</h2>
      {noteError ? (
        <div className="form-alert" role="alert">
          {noteError}
        </div>
      ) : null}

      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = noteContent.trim();
          if (!trimmed) {
            onValidationError('Enter a clinical triage note before saving.');
            return;
          }
          onSubmit(trimmed);
        }}
      >
        <div className="form-field">
          <label htmlFor={inputId}>Add Triage Note</label>
          <textarea
            id={inputId}
            rows={3}
            placeholder="Clinical rationale for triage decision..."
            value={noteContent}
            onChange={(event) => {
              onContentChange(event.target.value);
            }}
          />
        </div>
        <div>
          <button type="submit" className="primary-button" disabled={isSaving}>
            {isSaving ? 'Saving Note...' : 'Add Note'}
          </button>
        </div>
      </form>

      <div className="subpanel">
        {isLoading ? (
          <p className="muted">Loading triage notes...</p>
        ) : notes.length === 0 ? (
          <p className="muted">No triage notes recorded yet.</p>
        ) : (
          <ul className="capability-list">
            {notes.map((note) => (
              <li key={note.id}>
                <strong>{note.authorName}</strong> ({note.authorRole}) —{' '}
                <span className="muted">{new Date(note.createdAt).toLocaleString()}</span>
                <div>{note.content}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
