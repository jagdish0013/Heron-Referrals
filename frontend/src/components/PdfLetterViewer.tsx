import { useEffect, useState } from 'react';

import { extractApiErrorMessage } from '../api/client';
import { fetchReferralLetterBlob } from '../api/referrals';

interface PdfLetterViewerProps {
  referralId: number | null;
  filename: string;
  title?: string;
}

export function PdfLetterViewer({
  referralId,
  filename,
  title = 'Referral Letter PDF',
}: PdfLetterViewerProps) {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  useEffect(() => {
    if (!referralId) {
      setPdfUrl(null);
      return;
    }

    let active = true;
    let objectUrl: string | null = null;

    void fetchReferralLetterBlob(referralId)
      .then((blob) => {
        if (!active) {
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setPdfUrl(objectUrl);
        setPdfError(null);
      })
      .catch((error: unknown) => {
        if (active) {
          setPdfError(extractApiErrorMessage(error, 'Unable to load PDF letter.'));
        }
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [referralId]);

  return (
    <div className="summary-card">
      <div className="panel-header">
        <h2>{title}</h2>
        {pdfUrl ? (
          <a href={pdfUrl} download={filename} className="secondary-button link-btn">
            Download PDF
          </a>
        ) : null}
      </div>
      {pdfError ? (
        <p className="muted">{pdfError}</p>
      ) : pdfUrl ? (
        <iframe title={title} src={pdfUrl} className="pdf-frame" />
      ) : (
        <p className="muted">Loading PDF...</p>
      )}
    </div>
  );
}
