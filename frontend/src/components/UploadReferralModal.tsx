import { useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';

import { extractApiErrorMessage } from '../api/client';
import { uploadReferralRequest } from '../api/referrals';
import type { UploadReferralResponse } from '../types/referral';

const MAX_PDF_BYTES = 10 * 1024 * 1024;

interface UploadReferralModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploaded: () => void;
}

export function UploadReferralModal({ isOpen, onClose, onUploaded }: UploadReferralModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdReferral, setCreatedReferral] = useState<UploadReferralResponse | null>(null);

  if (!isOpen) {
    return null;
  }

  const validateAndSelectFile = (file: File | undefined): void => {
    if (!file) {
      return;
    }

    const isPdfMime = file.type === 'application/pdf';
    const isPdfName = file.name.toLowerCase().endsWith('.pdf');
    if (!isPdfMime && !isPdfName) {
      setErrorMessage('Only PDF files are supported.');
      setSelectedFile(null);
      return;
    }

    if (file.size === 0) {
      setErrorMessage('Selected PDF file is empty.');
      setSelectedFile(null);
      return;
    }

    if (file.size > MAX_PDF_BYTES) {
      setErrorMessage('File exceeds the maximum allowed size of 10 MB.');
      setSelectedFile(null);
      return;
    }

    setErrorMessage(null);
    setCreatedReferral(null);
    setSelectedFile(file);
    setIdempotencyKey(crypto.randomUUID());
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setIsDragging(false);
    validateAndSelectFile(event.dataTransfer.files[0]);
  };

  const handleUpload = async (): Promise<void> => {
    if (!selectedFile || isUploading) {
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setErrorMessage(null);
    try {
      const result = await uploadReferralRequest(selectedFile, idempotencyKey, (percent) => {
        setUploadProgress(percent);
      });
      setCreatedReferral(result);
      onUploaded();
    } catch (error) {
      setErrorMessage(extractApiErrorMessage(error, 'Failed to upload referral PDF.'));
    } finally {
      setIsUploading(false);
    }
  };

  const handleClose = (): void => {
    if (isUploading) {
      return;
    }
    setSelectedFile(null);
    setErrorMessage(null);
    setCreatedReferral(null);
    setUploadProgress(0);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="upload-title">
      <div className="modal-card">
        <div className="panel-header">
          <h2 id="upload-title">Upload Referral PDF</h2>
          <button
            type="button"
            className="secondary-button"
            onClick={handleClose}
            disabled={isUploading}
          >
            Close
          </button>
        </div>

        <p className="subtitle">
          Upload a text-based referral letter (PDF only, max 10 MB). Scanned/image-only PDFs are not
          supported.
        </p>

        {errorMessage ? (
          <div className="form-alert" role="alert">
            {errorMessage}
          </div>
        ) : null}

        {createdReferral ? (
          <div className="form-success" role="status">
            Referral uploaded successfully. ID: <strong>#{createdReferral.id}</strong> (State:{' '}
            {createdReferral.state}, Processing: {createdReferral.processingStatus}).{' '}
            <Link to={`/referrals/${String(createdReferral.id)}`} onClick={handleClose}>
              View Referral Details
            </Link>
          </div>
        ) : null}

        <div
          className={`dropzone ${isDragging ? 'dropzone-active' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => {
            setIsDragging(false);
          }}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            aria-label="Referral PDF file"
            className="hidden-file-input"
            onChange={(event) => {
              validateAndSelectFile(event.target.files?.[0]);
            }}
          />
          <p className="muted">
            {selectedFile
              ? `Selected: ${selectedFile.name} (${String(Math.max(1, Math.round(selectedFile.size / 1024)))} KB)`
              : 'Drag and drop a PDF letter here, or choose a file.'}
          </p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              fileInputRef.current?.click();
            }}
            disabled={isUploading}
          >
            Choose PDF File
          </button>
        </div>

        {isUploading ? (
          <div className="progress-container">
            <div className="progress-bar" style={{ width: `${String(uploadProgress)}%` }} />
            <span className="muted">Uploading... {uploadProgress}%</span>
          </div>
        ) : null}

        <div className="modal-actions">
          <button
            type="button"
            className="primary-button"
            disabled={!selectedFile || isUploading || createdReferral !== null}
            onClick={() => {
              void handleUpload();
            }}
          >
            {isUploading ? 'Uploading...' : 'Submit Referral'}
          </button>
        </div>
      </div>
    </div>
  );
}
