import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { personalPadRule, roundFrameRule, roundRule, sheetRule, type Id } from '@zukumi/model';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import type { BoardRules, TransactionGuard } from '../document/guards.ts';
import { CLOCK } from '../tokens.ts';
import { workshopOf } from '../workshop/workshop-store.ts';
import { areaOf, incognitoMode, phaseAt } from './round-store.ts';

/** Keeps open changes from getting in the way of a round, and from telling something about it. */
@Injectable()
export class RoundGuard implements TransactionGuard, OnModuleInit {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(Documents) private readonly documents: Documents,
  ) {}

  onModuleInit(): void {
    this.documents.guardWith(this);
  }

  async load(board: Id, _actors: readonly Id[], transaction: Database): Promise<BoardRules> {
    const now = this.clock.now();
    const { round = null, begun = null } = (await incognitoMode(transaction, board, now)) ?? {};
    const phase = round && phaseAt(round, now);
    // Without names in the round, the notes that come after it have none either.
    const isUnnamed = begun !== null && begun.names !== 'shown';
    const throughout = begun === null ? [sheetRule] : [sheetRule, personalPadRule];
    if (round === null || phase === 'over') return { rulesFor: () => throughout, isUnnamed };
    const area = areaOf(round);
    const always = [...throughout, roundFrameRule(area)];
    if (phase === 'announced') return { rulesFor: () => always, isUnnamed };
    const { moderator_id: moderator } = await workshopOf(transaction, board);
    return {
      rulesFor: (actor) => [...always, roundRule(area, { mayPlaceOpenly: actor === moderator })],
      isUnnamed,
    };
  }
}
