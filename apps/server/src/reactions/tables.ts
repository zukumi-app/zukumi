import type { Id } from '@zukumi/model';
import type { ReactionEmoji } from '@zukumi/model/service';

export interface ReactionTables {
  /** One for each person and note. */
  note_reaction: {
    board_id: Id;
    object_id: Id;
    person_id: Id;
    emoji: ReactionEmoji;
    /** The step that has hidden it. Undoing the step shows it again. */
    cleared_in: Id | null;
    /** The undone step that has shown it again. Repeating the step hides it once more. */
    restored_from: Id | null;
  };
}
