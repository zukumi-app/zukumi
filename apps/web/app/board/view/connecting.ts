import type { EngineLabels } from '@zukumi/engine';
import type { BoardObject, Id } from '@zukumi/model';
import { useConnecting } from '~/connectors/use-connecting';
import { stackedNotes, type StackedNote } from '~/kinds/stack/stacked-notes';
import { templatesFrom } from '~/toolbar/templates';
import { useBallot } from '~/votes/use-ballot';
import { engineLabels } from '../labels';
import type { BoardCore } from './core';

export interface BoardConnectingPart {
  readonly ballot: ReturnType<typeof useBallot>;
  readonly connecting: ReturnType<typeof useConnecting>;
}

/** Connecting objects and voting for them. */
export function useBoardConnecting(core: BoardCore): BoardConnectingPart {
  const { props } = core;
  const connecting = useConnecting({
    desk: () => core.desk,
    selected: core.objects.selected,
    mayEdit: core.phase.mayEdit,
    templates: () => templatesFrom(core.connection.requiredDefaults()),
    write: core.writing.writing.write,
    isHidden: core.objects.isHidden,
  });
  const ballot = useBallot({
    voting: props.voting,
    isResultShown: () => props.isResultShown,
    engineState: core.state.engineState,
    get: (id) => {
      toValue(core.state.revision);
      return core.desk?.session?.view.get(id);
    },
    isWriting: () => core.writing.writing.object.value !== null,
  });

  return { ballot, connecting };
}

export interface BoardLabelsPart {
  readonly describing: {
    personName: (account: string) => string | null;
    shortName: (account: string) => string | null;
    isAway: (account: string) => boolean;
    authorOf: (object: BoardObject) => string | null;
    notesOf: (stack: string) => StackedNote[];
    dayOf: (day: string) => string;
  };
  readonly labels: ComputedRef<EngineLabels>;
}

/** How objects are described to people. */
export function useBoardLabels(core: BoardCore): BoardLabelsPart {
  const { props } = core;

  /** What descriptions need beyond the object itself. */
  const describing = {
    personName: (account: Id) => (props.incognito === null ? core.naming.nameOf(account) : null),
    shortName: (account: Id) =>
      props.incognito === null ? core.naming.shortNameOf(account) : null,
    isAway: (account: Id) => core.figures.figures.value.get(account)?.isHere === false,
    authorOf: core.authorship.authors.authorOf,
    notesOf: (stack: Id) => {
      const view = core.desk?.session?.view;
      return view === undefined ? [] : stackedNotes(stack, view);
    },
    dayOf: useDayName(),
  };
  const labels = computed<EngineLabels>(() => {
    // Names are looked up later, and then every description changes.
    toValue(core.authorship.authors.names);
    toValue(() => props.incognito);
    toValue(core.figures.figures);
    const plain = engineLabels(core.tellers.text, describing);
    const { describe } = core.connecting.ballot;
    return { ...plain, describe: (object) => describe(plain.describe(object), object.id) };
  });

  return { describing, labels };
}
