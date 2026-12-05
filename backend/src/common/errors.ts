export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class ReferralVersionConflictError extends AppError {
  public readonly currentVersion: number;

  constructor(
    currentVersion: number,
    message = 'This referral has been updated by another user. Please reload the latest information before making further changes.',
  ) {
    super(message, 409, 'REFERRAL_VERSION_CONFLICT');
    this.name = 'ReferralVersionConflictError';
    this.currentVersion = currentVersion;
  }
}
