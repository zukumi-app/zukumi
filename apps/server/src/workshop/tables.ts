import type { Id } from '@zukumi/model';
import type { AgendaStep, ToolName } from '@zukumi/model/service';
import type { ColumnType } from 'kysely';

/** Written as JSON text, because the driver would turn arrays into arrays of the database. */
type Json<T> = ColumnType<T, string, string>;
type NullableJson<T> = ColumnType<T | null, string | null, string | null>;

export interface Turns {
  people: Id[];
  position: number;
}

export interface WorkshopTables {
  /** Exists as soon as somebody has moderated the board. */
  workshop: {
    board_id: Id;
    moderator_id: Id | null;
    /** Renewed while the moderator is on the board. */
    moderator_seen_at: Date | null;
    /** Until then, everybody who may comment may also edit. */
    open_until: Date | null;
    brief: string | null;
    tools: NullableJson<ToolName[]>;
    current_step: Id | null;
    turns: NullableJson<Turns>;
    presentation: NullableJson<{ id?: Id; presenter: Id; frame: Id }>;
    timer_ends_at: Date | null;
    timer_remaining_ms: number | null;
    /** `null` without a timer. */
    timer_duration_ms: number | null;
  };
  agenda_step: {
    board_id: Id;
    id: Id;
    position: number;
    brief: string;
    frame_id: Id | null;
    duration_ms: number | null;
    tools: NullableJson<ToolName[]>;
    activity: Json<AgendaStep['activity']>;
  };
  board_facilitator: { board_id: Id; person_id: Id };
  /** Only for the person who has written it. */
  presenter_note: { board_id: Id; frame_id: Id; person_id: Id; text: string };
}
