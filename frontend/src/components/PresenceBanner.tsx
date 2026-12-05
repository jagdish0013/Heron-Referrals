import type { PresenceViewer } from '../types/realtime';

interface PresenceBannerProps {
  viewers: PresenceViewer[];
  currentUserId?: number;
}

export function PresenceBanner({ viewers, currentUserId }: PresenceBannerProps) {
  if (viewers.length === 0) {
    return null;
  }

  return (
    <div className="presence-bar" aria-label="Currently viewing users">
      <span className="presence-label">Currently viewing:</span>
      <div className="badge-group">
        {viewers.map((viewer) => (
          <span key={viewer.userId} className="presence-pill">
            <span className="presence-dot" aria-hidden="true" />
            {viewer.fullName} ({viewer.role}){viewer.userId === currentUserId ? ' • You' : ''}
          </span>
        ))}
      </div>
    </div>
  );
}
