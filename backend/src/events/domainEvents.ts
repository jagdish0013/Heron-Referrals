import { logger } from '../utils/logger.js';

export type WorkflowDomainEventType =
  | 'referral.submitted'
  | 'referral.assigned'
  | 'referral.rejected'
  | 'referral.on_hold'
  | 'referral.urgent_deadline_passed';

export interface WorkflowDomainEvent {
  type: WorkflowDomainEventType;
  organisationId: number;
  referralId: number;
  actorUserId?: number;
  triageCycle?: number;
  assigneeUserIds?: number[];
  reason?: string;
  occurredAt: string;
}

export type DomainEventListener = (event: WorkflowDomainEvent) => Promise<void> | void;

class DomainEventBus {
  private readonly listeners = new Set<DomainEventListener>();

  public subscribe(listener: DomainEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async publish(event: WorkflowDomainEvent): Promise<void> {
    logger.info(
      {
        eventType: event.type,
        organisationId: event.organisationId,
        referralId: event.referralId,
        triageCycle: event.triageCycle,
      },
      'Domain workflow event emitted',
    );

    for (const listener of this.listeners) {
      try {
        await listener(event);
      } catch (error) {
        logger.error(
          { err: error, eventType: event.type, referralId: event.referralId },
          'Domain event listener failed',
        );
      }
    }
  }
}

export const domainEventBus = new DomainEventBus();
