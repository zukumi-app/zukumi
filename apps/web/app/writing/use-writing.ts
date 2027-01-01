import type { Id } from '@zukumi/model';
import { shallowRef } from 'vue';
import type { ShownFormat } from './writing-contract';
import { fieldCommands, openingCommands, waitingCommands } from './writing-commands';
import type { WritingContext } from './writing-context';
import { WritingInvitation } from './writing-invitation';
import { preparation } from './writing-preparation';
import { WritingStarts } from './writing-starts';
import type { Writing, WritingSurroundings } from './writing-surroundings';
import { candidateIn, followBoard } from './writing-watchers';

export type { WritingSurroundings };

/** Connects the writing field with the canvas: when it opens, waits and closes. */
export function useWriting(surroundings: WritingSurroundings): Writing {
  const context: WritingContext = {
    surroundings,
    object: shallowRef<Id | null>(null),
    format: shallowRef<ShownFormat | null>(null),
    invitation: shallowRef<Id | null>(null),
    candidate: candidateIn(surroundings),
    desk: null,
    writing: null,
    openIn: null,
    early: null,
    begun: [],
    handed: [],
    wish: null,
  };
  const starts = new WritingStarts(context);
  const invitation = new WritingInvitation(context, starts);
  followBoard(context, starts);

  return {
    object: context.object,
    format: context.format,
    prepare: preparation(context, { starts, invitation }),
    changed: (ids) => {
      context.writing?.boardChanged(ids);
      invitation.boardChanged();
    },
    ...openingCommands(context, starts),
    ...fieldCommands(context),
    ...waitingCommands(context, starts),
  };
}
