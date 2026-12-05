interface MarkSeenCardProps {
  title: string;
  seenReference: string;
  seenError: string | null;
  isPending: boolean;
  onReferenceChange: (value: string) => void;
  onSubmit: (trimmedReference: string) => void;
  onValidationError: (message: string) => void;
}

export function MarkSeenCard({
  title,
  seenReference,
  seenError,
  isPending,
  onReferenceChange,
  onSubmit,
  onValidationError,
}: MarkSeenCardProps) {
  return (
    <div className="summary-card section-gap">
      <h2>{title}</h2>
      {seenError ? (
        <div className="form-alert" role="alert">
          {seenError}
        </div>
      ) : null}
      <form
        className="toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = seenReference.trim();
          if (!trimmed) {
            onValidationError('Appointment reference is required to mark as Seen.');
            return;
          }
          onSubmit(trimmed);
        }}
      >
        <input
          type="text"
          aria-label="Appointment reference"
          placeholder="Appointment reference..."
          value={seenReference}
          onChange={(event) => {
            onReferenceChange(event.target.value);
          }}
        />
        <button type="submit" className="primary-button" disabled={isPending}>
          {isPending ? 'Recording...' : 'Mark as Seen'}
        </button>
      </form>
    </div>
  );
}
