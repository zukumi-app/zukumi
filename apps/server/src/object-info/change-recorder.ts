import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import type { EntryObserver, SavedEntries } from '../document/entry-observer.ts';
import { incognitoMode } from '../rounds/round-store.ts';
import { CLOCK } from '../tokens.ts';
import { anonymousAmong, isRelevant, marksOf, type Mark } from './marks.ts';
import { recordMarks, thoseFromTemplates } from './record-marks.ts';
import { Inject } from '../inject.ts';

/**
 * Keeps who has created an object and who has changed it last, on boards that want it. What must never
 * name anybody is noted on every board, because the setting may be turned on afterwards.
 */
@Injectable()
export class ChangeRecorder implements EntryObserver, OnModuleInit {
  private readonly clock: Clock;
  private readonly documents: Documents;

  constructor(@Inject(CLOCK) clock: Clock, @Inject(Documents) documents: Documents) {
    this.clock = clock;
    this.documents = documents;
  }

  onModuleInit(): void {
    this.documents.observeWith(this);
  }

  async saved(
    { board, entries, before, actors, unnamed }: SavedEntries,
    transaction: Database,
  ): Promise<null> {
    const operations = entries.flatMap((entry) => entry.operations).filter(isRelevant);
    if (operations.length === 0) return null;
    const { isRecording } = await transaction
      .selectFrom('board')
      .select('records_changes as isRecording')
      .where('id', '=', board)
      .executeTakeFirstOrThrow();
    // Only what is new can need a seal on a board that keeps nothing.
    if (!isRecording && !operations.some(({ op }) => op === 'create')) return null;
    const now = this.clock.now();
    const isIncognito = (await incognitoMode(transaction, board, now)) !== null;
    const anonymous = anonymousAmong(operations, before);
    const fromTemplate = await thoseFromTemplates(transaction, board, anonymous);
    const marks = marksOf(entries, before, actors, { isIncognito, unnamed, fromTemplate });
    await recordMarks(transaction, board, isRecording ? marks : onlySealed(marks), now);
    return null;
  }
}

function onlySealed(marks: ReadonlyMap<Id, Mark>): ReadonlyMap<Id, Mark> {
  return new Map([...marks].filter(([, { isSealed }]) => isSealed));
}
