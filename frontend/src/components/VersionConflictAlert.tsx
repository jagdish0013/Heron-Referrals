interface VersionConflictAlertProps {
  message: string | null;
  onReload: () => void;
  isReloading?: boolean;
}

export function VersionConflictAlert({
  message,
  onReload,
  isReloading = false,
}: VersionConflictAlertProps) {
  if (!message) {
    return null;
  }

  return (
    <div className="form-alert conflict-banner" role="alert">
      <div>
        <strong>Update Conflict Detected:</strong> {message}
      </div>
      <button type="button" className="primary-button" disabled={isReloading} onClick={onReload}>
        {isReloading ? 'Reloading...' : 'Reload Latest Referral'}
      </button>
    </div>
  );
}
