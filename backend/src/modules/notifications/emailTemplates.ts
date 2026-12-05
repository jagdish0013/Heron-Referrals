import { DateTime } from 'luxon';

import { escapeHtml } from '../../utils/html.js';

import type { EmailNotificationType } from './emailNotification.model.js';

function readStringField(data: Record<string, unknown>, key: string, fallback: string): string {
  const value = data[key];
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return fallback;
}

function formatInTimezone(iso: string | null | undefined, timezone: string): string {
  if (!iso) {
    return 'Not specified';
  }
  const dt = DateTime.fromISO(iso, { zone: 'utc' }).setZone(timezone || 'UTC');
  if (!dt.isValid) {
    return iso;
  }
  const zoneLabel = dt.zoneName || timezone;
  return `${dt.toFormat('yyyy-LL-dd HH:mm')} (${zoneLabel})`;
}

export interface RenderedEmailContent {
  subject: string;
  text: string;
  html: string;
}

export function renderNotificationEmail(
  type: EmailNotificationType,
  data: Record<string, unknown>,
): RenderedEmailContent {
  const referenceNumber = readStringField(data, 'referenceNumber', 'Referral');
  const referralUrl = readStringField(data, 'referralUrl', '');
  const patientName = readStringField(data, 'patientName', 'Linked Patient');
  const specialty = readStringField(data, 'specialty', 'General');
  const urgency = readStringField(data, 'urgency', 'Standard');
  const timezone = readStringField(data, 'organisationTimezone', 'UTC');
  const receivedAt = formatInTimezone(
    typeof data.receivedAt === 'string' ? data.receivedAt : null,
    timezone,
  );
  const organisationName = readStringField(data, 'organisationName', 'Heron Clinic');

  if (type === 'TRIAGE_ASSIGNMENT') {
    const subject = `Heron Referrals: Triage assignment for ${referenceNumber}`;
    const text = [
      `Hello,`,
      ``,
      `A referral has been assigned to you for clinical triage at ${organisationName}.`,
      `Referral Reference: ${referenceNumber}`,
      `Patient: ${patientName}`,
      `Specialty: ${specialty}`,
      `Urgency: ${urgency}`,
      `Received: ${receivedAt}`,
      `Open Referral: ${referralUrl}`,
    ].join('\n');

    const html = `
      <div style="font-family: sans-serif; color: #1f2937; line-height: 1.5;">
        <h2>Referral Assigned for Clinical Triage</h2>
        <p>A referral at <strong>${escapeHtml(organisationName)}</strong> requires your triage review.</p>
        <ul>
          <li><strong>Referral Reference:</strong> ${escapeHtml(referenceNumber)}</li>
          <li><strong>Patient:</strong> ${escapeHtml(patientName)}</li>
          <li><strong>Specialty:</strong> ${escapeHtml(specialty)}</li>
          <li><strong>Urgency:</strong> ${escapeHtml(urgency)}</li>
          <li><strong>Received:</strong> ${escapeHtml(receivedAt)}</li>
        </ul>
        <p><a href="${escapeHtml(referralUrl)}">Open Referral in Heron Referrals</a></p>
      </div>
    `.trim();

    return { subject, text, html };
  }

  if (type === 'REFERRAL_REJECTED' || type === 'REFERRAL_ON_HOLD') {
    const statusLabel = type === 'REFERRAL_REJECTED' ? 'Rejected' : 'On Hold';
    const reason = readStringField(data, 'reason', 'No reason provided');
    const subject = `Heron Referrals: Referral ${referenceNumber} status updated (${statusLabel})`;
    const text = [
      `Hello,`,
      ``,
      `Referral ${referenceNumber} (${organisationName}) has been updated to ${statusLabel}.`,
      `Patient: ${patientName}`,
      `Current Status: ${statusLabel}`,
      `Decision Reason: ${reason}`,
      `Open Referral: ${referralUrl}`,
    ].join('\n');

    const html = `
      <div style="font-family: sans-serif; color: #1f2937; line-height: 1.5;">
        <h2>Referral ${escapeHtml(statusLabel)}</h2>
        <p>A referral you submitted at <strong>${escapeHtml(organisationName)}</strong> requires attention.</p>
        <ul>
          <li><strong>Referral Reference:</strong> ${escapeHtml(referenceNumber)}</li>
          <li><strong>Patient:</strong> ${escapeHtml(patientName)}</li>
          <li><strong>Current Status:</strong> ${escapeHtml(statusLabel)}</li>
          <li><strong>Reason:</strong> ${escapeHtml(reason)}</li>
        </ul>
        <p><a href="${escapeHtml(referralUrl)}">Review Referral in Heron Referrals</a></p>
      </div>
    `.trim();

    return { subject, text, html };
  }

  const deadlineFormatted = formatInTimezone(
    typeof data.urgentDeadlineAt === 'string' ? data.urgentDeadlineAt : null,
    timezone,
  );
  const currentState = readStringField(data, 'state', 'OPEN');
  const subject = `Heron Referrals: Urgent booking deadline passed for ${referenceNumber}`;
  const text = [
    `Attention Organisation Admin,`,
    ``,
    `An urgent referral at ${organisationName} has passed its urgent booking deadline without being booked.`,
    `Referral Reference: ${referenceNumber}`,
    `Patient: ${patientName}`,
    `Specialty: ${specialty}`,
    `Current Status: ${currentState}`,
    `Urgent Booking Deadline (${timezone}): ${deadlineFormatted}`,
    `Open Referral: ${referralUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: sans-serif; color: #1f2937; line-height: 1.5;">
      <h2>Urgent Booking Deadline Passed</h2>
      <p>An urgent referral at <strong>${escapeHtml(organisationName)}</strong> is overdue for booking.</p>
      <ul>
        <li><strong>Referral Reference:</strong> ${escapeHtml(referenceNumber)}</li>
        <li><strong>Patient:</strong> ${escapeHtml(patientName)}</li>
        <li><strong>Specialty:</strong> ${escapeHtml(specialty)}</li>
        <li><strong>Current Status:</strong> ${escapeHtml(currentState)}</li>
        <li><strong>Urgent Booking Deadline:</strong> ${escapeHtml(deadlineFormatted)}</li>
      </ul>
      <p><a href="${escapeHtml(referralUrl)}">Open Referral in Heron Referrals</a></p>
    </div>
  `.trim();

  return { subject, text, html };
}
