import { Injectable, Logger } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { personRefSchema, type PersonRef } from '@zukumi/model/service';
import { z } from 'zod';
import { parseJson } from '../json.ts';
import { describeError } from '../log.ts';
import { Bus } from './bus.ts';
import { Inject } from '../inject.ts';

const lifetimeSeconds = 10;
const peopleSchema = z.array(personRefSchema);

/** Who works on which board right now, for the overview. Without the bus nobody is listed. */
@Injectable()
export class PresentPeople {
  private readonly logger = new Logger(PresentPeople.name);

  private readonly bus: Bus;

  constructor(@Inject(Bus) bus: Bus) {
    this.bus = bus;
  }

  /** Each instance reports its own people and repeats that before the report expires. */
  report(board: Id, instance: Id, people: readonly PersonRef[]): void {
    if (this.bus.isUp) void this.write(keyOf(board), instance, people);
  }

  async on(boards: readonly Id[]): Promise<ReadonlyMap<Id, PersonRef[]>> {
    if (!this.bus.isUp || boards.length === 0) return new Map();
    try {
      const reports = await Promise.all(boards.map((board) => this.bus.store.hvals(keyOf(board))));
      return new Map(boards.map((board, index) => [board, merge(reports[index] ?? [])]));
    } catch (error) {
      this.logger.warn('reports not readable', describeError(error));
      return new Map();
    }
  }

  /** People without an account, as reported by all instances. Everybody counts once. */
  async guestsOn(board: Id): Promise<ReadonlySet<Id>> {
    const people = (await this.on([board])).get(board) ?? [];
    return new Set(people.filter(({ label }) => label === 'guest').map(({ id }) => id));
  }

  /** Never fails, because the overview is not worth a connection to a board. */
  private async write(key: string, instance: Id, people: readonly PersonRef[]): Promise<void> {
    const { store } = this.bus;
    try {
      if (people.length === 0) {
        await store.hdel(key, instance);
        return;
      }
      const report = JSON.stringify(people);
      await store.call('HSETEX', key, 'EX', lifetimeSeconds, 'FIELDS', 1, instance, report);
    } catch (error) {
      this.logger.warn('report lost', describeError(error));
    }
  }
}

/** One person can have several tabs open, also on several instances. */
function merge(reports: readonly string[]): PersonRef[] {
  const people = reports.flatMap((report) => {
    const parsed = peopleSchema.safeParse(parseJson(report));
    return parsed.success ? parsed.data : [];
  });
  return [...new Map(people.map((person) => [person.id, person])).values()];
}

function keyOf(board: Id): string {
  return `present:${board}`;
}
