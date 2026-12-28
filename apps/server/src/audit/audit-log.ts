import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Clock } from '../clock.ts';
import type { DatabaseTransaction } from '../database/database.ts';
import { CLOCK } from '../tokens.ts';
import type { AuditEvent, RecordedValue } from './audit-event.ts';
import { Inject } from '../inject.ts';

/** Record of what the administration does. The database refuses to change or remove entries. */
@Injectable()
export class AuditLog {
  private readonly clock: Clock;

  constructor(@Inject(CLOCK) clock: Clock) {
    this.clock = clock;
  }

  /** Has to run inside the transaction of the action. Then neither exists without the other. */
  async record(transaction: DatabaseTransaction, event: AuditEvent): Promise<void> {
    const { actor, action, target, before, after } = event;
    await transaction
      .insertInto('audit_event')
      .values({
        id: randomUUID(),
        happened_at: this.clock.now(),
        actor_id: actor,
        action,
        target_type: target.type,
        target_id: target.id,
        before: toJson(before),
        after: toJson(after),
      })
      .execute();
  }
}

function toJson(value: RecordedValue | undefined): string | null {
  return value === undefined ? null : JSON.stringify(value);
}
