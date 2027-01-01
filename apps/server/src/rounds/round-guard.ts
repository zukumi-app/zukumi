import { Injectable, type OnModuleInit } from '@nestjs/common';
import { personalPadRule, roundFrameRule, roundRule, sheetRule, type Id } from '@zukumi/model';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import type { BoardRules, Named, TransactionGuard } from '../document/guards.ts';
import { CLOCK } from '../tokens.ts';
import { workshopOf } from '../workshop/workshop-store.ts';
import {
  areaOf,
  hiddenWithoutSheet,
  incognitoMode,
  phaseAt,
  unnamedAmong,
  unnamedBy,
} from './round-store.ts';
import { Inject } from '../inject.ts';

/** Keeps open changes from getting in the way of a round, and from telling something about it. */
@Injectable()
export class RoundGuard implements TransactionGuard, OnModuleInit {
  private readonly clock: Clock;
  private readonly documents: Documents;

  constructor(@Inject(CLOCK) clock: Clock, @Inject(Documents) documents: Documents) {
    this.clock = clock;
    this.documents = documents;
  }

  onModuleInit(): void {
    this.documents.guardWith(this);
  }

  async load(board: Id, { rounds }: Named, transaction: Database): Promise<BoardRules> {
    const now = this.clock.now();
    const { round = null, begun = null } = (await incognitoMode(transaction, board, now)) ?? {};
    const phase = round === null ? null : phaseAt(round, now);
    // Without names in the round, the notes that come after it have none either.
    const always = {
      isUnnamed: unnamedBy({ begun }) !== null,
      unnamedRounds: await unnamedAmong(transaction, board, rounds, now),
      reservedObjects: round === null ? 0 : await hiddenWithoutSheet(transaction, round),
    };
    const throughout = begun === null ? [sheetRule] : [sheetRule, personalPadRule];
    if (round === null || phase === 'over') return { rulesFor: () => throughout, ...always };
    const area = areaOf(round);
    const announced = [...throughout, roundFrameRule(area)];
    if (phase === 'announced') return { rulesFor: () => announced, ...always };
    const { moderator_id: moderator } = await workshopOf(transaction, board);
    return {
      rulesFor: (actor) => [...announced, roundRule(area, { mayPlaceOpenly: actor === moderator })],
      ...always,
    };
  }
}
