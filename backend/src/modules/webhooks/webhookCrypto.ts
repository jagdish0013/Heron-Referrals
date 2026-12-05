import crypto from 'node:crypto';

import { env } from '../../config/env.js';

function getEncryptionKey(): Buffer {
  const material = env.WEBHOOK_SECRET_ENCRYPTION_KEY ?? env.JWT_ACCESS_SECRET;
  return crypto.createHash('sha256').update(material).digest();
}

export function generateWebhookSigningSecret(): string {
  return `whsec_${crypto.randomBytes(32).toString('base64url')}`;
}

export function encryptSigningSecret(plaintextSecret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintextSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSigningSecret(ciphertext: string): string {
  const parts = ciphertext.split('.');
  const [ivB64, tagB64, payloadB64] = parts;
  if (parts.length !== 3 || !ivB64 || !tagB64 || !payloadB64) {
    throw new Error('Malformed encrypted webhook signing secret');
  }
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const encrypted = Buffer.from(payloadB64, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function computeWebhookSignature(
  rawBody: string,
  secret: string,
  timestampSeconds: string,
): string {
  const signedPayload = `${timestampSeconds}.${rawBody}`;
  const digest = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  return `v1=${digest}`;
}

export function verifyWebhookSignature(
  rawBody: string,
  timestampHeader: string,
  signatureHeader: string,
  secret: string,
): boolean {
  const expected = computeWebhookSignature(rawBody, secret, timestampHeader);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(signatureHeader, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}
