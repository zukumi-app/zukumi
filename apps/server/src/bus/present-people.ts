import { Injectable, Logger } from '@nestjs/common';
import { limits, type Id } from '@zukumi/model';
import { personRefSchema, type PersonRef } from '@zukumi/model/service';
import { z } from 'zod';
import { parseJson } from '../json.ts';
import { describeError } from '../log.ts';
import { Bus } from './bus.ts';
import { Inject } from '../inject.ts';

const lifetimeSeconds = 10;
const peopleSchema = z.array(personRefSchema);

/** Gives a guest one of the places, all in one step. Whoever has one already keeps it. */
const takePlace = `
  local now = tonumber(redis.call('TIME')[1])
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
  local isNew = not redis.call('ZSCORE', KEYS[1], ARGV[1])
  if isNew and redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
  redis.call('ZADD', KEYS[1], now + tonumber(ARGV[3]), ARGV[1])
  redis.call('EXPIRE', KEYS[1], ARGV[3])
  return 1
`;
/** For guests who are here, even if there are more than places. */
const keepPlaces = `
  local ends = tonumber(redis.call('TIME')[1]) + tonumber(ARGV[1])
  for index = 2, #ARGV do redis.call('ZADD', KEYS[1], ends, ARGV[index]) end
  redis.call('EXPIRE', KEYS[1], ARGV[1])
`;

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
    if (this.bus.isUp) void this.write(board, instance, people);
  }

  /**
   * Holds one of the places on the board for the guest, across all instances and for a short time. After
   * that the reports keep it. Without the bus nobody can tell, so every guest gets one.
   */
  async hasPlaceFor(board: Id, guest: Id): Promise<boolean> {
    if (!this.bus.isUp) return true;
    try {
      const { guestsPerBoard } = limits;
      const given = await this.bus.store.eval(
        ...([takePlace, 1, placesOf(board), guest, guestsPerBoard, lifetimeSeconds] as const),
      );
      return given === 1;
    } catch (error) {
      this.logger.warn('place not reserved', describeError(error));
      return true;
    }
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
  private async write(board: Id, instance: Id, people: readonly PersonRef[]): Promise<void> {
    const { store } = this.bus;
    const key = keyOf(board);
    const guests = people.filter(({ label }) => label === 'guest').map(({ id }) => id);
    try {
      if (people.length === 0) {
        await store.hdel(key, instance);
        return;
      }
      const report = JSON.stringify(people);
      await store.call('HSETEX', key, 'EX', lifetimeSeconds, 'FIELDS', 1, instance, report);
      if (guests.length === 0) return;
      await store.eval(keepPlaces, 1, placesOf(board), lifetimeSeconds, ...guests);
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

function placesOf(board: Id): string {
  return `places:${board}`;
}

function keyOf(board: Id): string {
  return `present:${board}`;
}
