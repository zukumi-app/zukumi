import type { PeopleOnBoard } from '@zukumi/model/service';
import type { TalkMessage, WorkshopMessage } from '~/connection/session-contract';
import { untilLoaded } from '~/loading/retry';
import { useAskAgain } from '~/loading/use-ask-again';
import { useLaterTexts } from '~/loading/use-later-texts';
import { presentPersons } from '~/people/present';
import { useQuotaNotice } from '~/quotas/use-quota-notice';
import { currentMe } from '~/session/session';
import type { PageCore } from './core';

export interface PageReceivingPart {
  readonly onceReadable: (run: () => void) => void;
  readonly warnAboutQuota: ReturnType<typeof useQuotaNotice>;
  readonly receiveTalk: (message: TalkMessage) => void;
  readonly receiveWorkshop: (message: WorkshopMessage) => void;
}

/** Takes messages once they can be read. */
export function usePageReceiving(core: PageCore): PageReceivingPart {
  // Messages can lead to notices and announcements, whose texts arrive after the first picture.
  let hasLaterTexts = false;
  const laterTexts = untilLoaded(useLaterTexts(), useAskAgain())().then(() => {
    hasLaterTexts = true;
  });

  /** At once whenever possible, and always in the order in which the messages came. */
  function onceReadable(run: () => void): void {
    if (hasLaterTexts) run();
    else void laterTexts.then(run);
  }

  function receiveWorkshop(message: WorkshopMessage): void {
    onceReadable(() => {
      // A new connection may have missed some.
      if (message.type === 'connected' || message.type === 'reports_changed')
        void core.talk.reports.load();
      core.workshop.receive(message);
    });
  }

  function receiveTalk(message: TalkMessage): void {
    onceReadable(() => {
      core.talk.whenThere((commented) => {
        commented.receive(message);
      });
    });
  }

  const warnAboutQuota = useQuotaNotice();

  return { onceReadable, warnAboutQuota, receiveTalk, receiveWorkshop };
}

export interface PagePeoplePart {
  readonly everybody: ComputedRef<
    {
      readonly id: string;
      readonly name: string | null;
      readonly color:
        | 'ochre'
        | 'ocean'
        | 'violet'
        | 'green'
        | 'copper'
        | 'indigo'
        | 'berry'
        | 'olive'
        | 'umber'
        | 'slate'
        | 'plum'
        | 'graphite';
      readonly label: 'guest' | 'former_guest' | 'former_member' | null;
    }[]
  >;
  readonly mayStartRound: ComputedRef<boolean>;
  readonly votes: ComputedRef<Map<string, number>>;
  readonly sortRound: () => void;
  readonly loadPeople: () => Promise<PeopleOnBoard>;
}

/** Votes and people on the board. */
export function usePagePeople(core: PageCore): PagePeoplePart {
  const votes = computed(
    () =>
      new Map(
        core.workshop.workshopState.value?.vote?.result?.ranking.map((ranked) => [
          ranked.object,
          ranked.votes,
        ]),
      ),
  );

  /** After a reload nobody knows any more where the round was, so everything can be sorted. */
  function sortRound(): void {
    core.view.boardView.value?.sortRound(
      core.workshop.round.ended.value?.area ?? { type: 'board' },
    );
  }

  async function loadPeople(): Promise<PeopleOnBoard> {
    return (await core.view.boardView.value?.loadPeople()) ?? { people: [], assignable: [] };
  }

  /** Everybody who can have a turn, the own person first. */
  const everybody = computed(() => {
    const me = currentMe.value?.person;
    if (me === undefined) return [];
    return [me, ...presentPersons(core.opened.session.value?.people ?? [], me.id)];
  });
  const mayStartRound = computed(
    () => core.workshop.powers.value.mayControl && core.workshop.roundMoment.value === null,
  );

  return { everybody, mayStartRound, votes, sortRound, loadPeople };
}
