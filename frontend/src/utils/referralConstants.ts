import type { ReferralSpecialty, ReferralState, UrgencyLevel } from '../types/referral';

export const REFERRAL_STATE_OPTIONS: Array<{ value: ReferralState; label: string }> = [
  { value: 'RECEIVED', label: 'Received' },
  { value: 'AWAITING_TRIAGE', label: 'Awaiting Triage' },
  { value: 'ON_HOLD', label: 'On Hold' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'TRIAGED', label: 'Triaged' },
  { value: 'BOOKED', label: 'Booked' },
  { value: 'SEEN', label: 'Seen' },
];

export const SPECIALTY_OPTIONS: ReferralSpecialty[] = [
  'Cardiology',
  'Dermatology',
  'Orthopaedics',
  'Neurology',
  'Gastroenterology',
  'Other',
];

export const URGENCY_OPTIONS: UrgencyLevel[] = ['Routine', 'Soon', 'Urgent'];

export function formatWorkflowStatusLabel(state: ReferralState): string {
  switch (state) {
    case 'RECEIVED':
      return 'Received';
    case 'AWAITING_TRIAGE':
      return 'Awaiting Triage';
    case 'ON_HOLD':
      return 'On Hold';
    case 'REJECTED':
      return 'Rejected';
    case 'TRIAGED':
      return 'Triaged';
    case 'BOOKED':
      return 'Booked';
    case 'SEEN':
      return 'Seen';
  }
}

export function getWorkflowStatusClass(state: ReferralState): string {
  switch (state) {
    case 'SEEN':
    case 'TRIAGED':
    case 'BOOKED':
      return 'status-up';
    case 'REJECTED':
      return 'status-down';
    case 'ON_HOLD':
    case 'AWAITING_TRIAGE':
      return 'status-pending';
    case 'RECEIVED':
    default:
      return 'role-pill';
  }
}

export function getUrgencyClass(urgency: string | null): string {
  switch (urgency) {
    case 'Urgent':
      return 'status-down';
    case 'Soon':
      return 'status-pending';
    default:
      return 'role-pill';
  }
}
