import { announce } from '~/announce/announcer';
import { takeCarried } from '~/first-sentence/carried';
import { KeyMute } from '~/keyboard/key-mute';
import { useAskAgain } from '~/loading/use-ask-again';
import { showNotice } from '~/notice/notices';
import { isTextFixed } from '~/selection/fixed';
import { isHiding } from '~/rounds/use-open-objects';
import { currentMe } from '~/session/session';
import { templatesFrom } from '~/toolbar/templates';
import { begunInTab } from '~/writing/begun-texts';
import { useFullNotice } from '~/writing/use-full-notice';
import { useWriting } from '~/writing/use-writing';
import type { BarWish } from '~/writing/text-field';
import { engineLabels } from '../labels';
import type { BoardCore } from './core';

export interface BoardWishesPart {
  readonly mute: KeyMute;
  readonly barWish: ShallowRef<BarWish | null>;
  readonly textBar: ShallowRef<{ ask: (wish: BarWish) => void } | null>;
}

/** What the field asks of the bars that belong to it. */
export function useBoardWishes(core: BoardCore): BoardWishesPart {
  const mute = new KeyMute();
  const textBar = shallowRef<{ ask: (wish: BarWish) => void } | null>(null);
  const barWish = shallowRef<BarWish | null>(null);
  // The bars load with the first writing, and whoever is quicker does not have to ask again.
  watch(
    [barWish, textBar, core.elements.writingBar],
    ([wish, ...bars]) => {
      if (wish === null || bars.includes(null)) return;
      barWish.value = null;
      // Only one of them is shown, the other cannot take the focus.
      for (const bar of bars) bar?.ask(wish);
    },
    { flush: 'post' },
  );

  return { mute, barWish, textBar };
}

export interface BoardWritingPart {
  readonly writing: ReturnType<typeof useWriting>;
}

/** Writing in objects. */
export function useBoardWriting(core: BoardCore): BoardWritingPart {
  const { props } = core;
  const { text } = core.tellers;
  const writing = useWriting({
    parent: core.elements.page,
    begun: begunInTab(currentMe.value?.person.id ?? '', props.board.id),
    earlyKeys: props.earlyKeys,
    takeCarried: () => takeCarried(currentMe.value?.person.id ?? '', props.board.id),
    engineState: core.state.engineState,
    mayEdit: core.phase.mayEdit,
    // An open menu would lose the focus to the field and close again.
    continuesChosen: computed(
      () =>
        !props.voting.isOpen.value &&
        core.state.menu.value === null &&
        core.state.measuringAt.value === null &&
        core.state.informing.value === null &&
        core.state.assigning.value === null,
    ),
    templates: () => templatesFrom(core.connection.requiredDefaults()),
    nameOf: (object) => engineLabels(text, core.labels.describing).describe(object),
    isFixed: (object) => isTextFixed(object, core.habits.mayProtect.value),
    staysEmpty: ({ id, kind }) =>
      kind === 'note' && isHiding(props.round) && !core.objects.isHidden(id),
    divertedFromEmpty: () => {
      showNotice({ text: text('rounds.emptyStays') });
    },
    askAgain: useAskAgain('writing.notLoaded', 'writing.stillNotLoaded'),
    invited: () => {
      announce(text('board.invitation'));
    },
    interrupted: () => {
      core.wishes.mute.start(performance.now());
      core.desk?.engine.focus();
    },
    checked: (isDone) => {
      announce(text(isDone ? 'writing.ticked' : 'writing.unticked'));
    },
    full: useFullNotice(),
    asked: (wish) => {
      core.wishes.barWish.value = wish;
    },
    added: (operations) => {
      core.confirming.confirmChange(operations);
    },
  });

  return { writing };
}
