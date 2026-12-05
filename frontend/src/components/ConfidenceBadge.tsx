import type { FieldExtractionStatus } from '../types/referral';

interface ConfidenceBadgeProps {
  confidence: number;
  status: FieldExtractionStatus;
}

export function ConfidenceBadge({ confidence, status }: ConfidenceBadgeProps) {
  if (status === 'MISSING') {
    return <span className="confidence-pill confidence-missing">Missing (0.00)</span>;
  }

  const level = confidence >= 0.85 ? 'high' : confidence >= 0.6 ? 'medium' : 'low';
  const label = level === 'high' ? 'High' : level === 'medium' ? 'Medium' : 'Low';

  return (
    <span className={`confidence-pill confidence-${level}`}>
      {label} ({confidence.toFixed(2)})
    </span>
  );
}
