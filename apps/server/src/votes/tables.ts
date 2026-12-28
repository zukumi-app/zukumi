import type { Id } from '@zukumi/model';
import type { VoteResult } from '@zukumi/model/service';
import type { ColumnType } from 'kysely';

export interface VoteTables {
  /** At most one open vote for each board. */
  vote: {
    id: Id;
    board_id: Id;
    question: string;
    per_person: number;
    per_object: number;
    frame_id: Id | null;
    guests_may_vote: boolean;
    started_at: Date;
    ends_at: Date | null;
    remaining_ms: number | null;
    closed_at: Date | null;
    result: ColumnType<VoteResult | null, string | undefined, string>;
  };
  /** Exists only while the vote is open, like the reports. */
  vote_choice: { vote_id: Id; person_id: Id; object_id: Id; votes: number };
  vote_done: { vote_id: Id; person_id: Id };
}
