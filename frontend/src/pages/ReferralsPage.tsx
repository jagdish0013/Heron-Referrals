import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ReferralDashboard } from '../components/ReferralDashboard';
import { UploadReferralModal } from '../components/UploadReferralModal';

export function ReferralsPage() {
  const queryClient = useQueryClient();
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  return (
    <section className="page-section">
      <div className="dashboard-header">
        <div>
          <h1>Referrals</h1>
          <p className="subtitle">
            Upload referral PDFs, manage triage submission, and schedule clinic appointments.
          </p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            setIsUploadOpen(true);
          }}
        >
          Upload Referral
        </button>
      </div>

      <UploadReferralModal
        isOpen={isUploadOpen}
        onClose={() => {
          setIsUploadOpen(false);
        }}
        onUploaded={() => {
          void queryClient.invalidateQueries({ queryKey: ['referrals'] });
        }}
      />

      <ReferralDashboard />
    </section>
  );
}
