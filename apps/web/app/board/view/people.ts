import { can, type Id } from '@zukumi/model';
import type { PeopleOnBoard } from '@zukumi/model/service';
import { loadBoardPeople } from '~/api/routes';
import { showNotice } from '~/notice/notices';
import type { AssigningState } from '~/people/assigning';
import { NamedPeople } from '~/people/named-people';
import type { BoardCore } from './core';

export interface BoardNamingPart {
  readonly assigningState: ComputedRef<AssigningState>;
  readonly nameOf: (account: Id) => string | null;
  readonly shortNameOf: (account: Id) => string | null;
  readonly peopleRevision: ShallowRef<number>;
  readonly people: NamedPeople;
  readonly explainAssigning: () => void;
  readonly loadNamedPeople: () => Promise<PeopleOnBoard>;
}

/** The names of people in charge. */
export function useBoardNaming(core: BoardCore): BoardNamingPart {
  const { props, emit } = core;
  const assigningState = computed<AssigningState>(() => {
    if (props.incognito !== null) return 'unnamed';
    return props.board.allowsAssigning ? 'on' : 'off';
  });

  /** Whoever wonders why nothing has happened can change it at once, if they may. */
  function explainAssigning(): void {
    const mayTurnOn = can(core.arranging.right.value, 'change_settings');
    const run = (): void => {
      emit('allowAssigning');
    };
    showNotice({
      text: core.tellers.text('assign.off'),
      ...(mayTurnOn && { action: { label: core.tellers.text('assign.turnOn'), run } }),
    });
  }

  /** Names on cards, which the board itself only knows as accounts. */
  const peopleRevision = shallowRef(0);
  const people = new NamedPeople({
    load: () => loadBoardPeople(props.board.id),
    // A new object, because the canvas compares.
    changed: () => {
      peopleRevision.value += 1;
      core.desk?.engine.update({ labels: { ...core.labels.labels.value } });
    },
  });

  function nameOf(account: Id): string | null {
    const person = people.find(account);
    return person === null ? null : core.tellers.personName(person);
  }

  function shortNameOf(account: Id): string | null {
    const person = people.find(account);
    return person === null ? null : core.tellers.shortName(person, people.known);
  }

  async function loadNamedPeople(): Promise<PeopleOnBoard> {
    return props.incognito === null ? people.all() : { people: [], assignable: [] };
  }

  return {
    assigningState,
    nameOf,
    shortNameOf,
    peopleRevision,
    people,
    explainAssigning,
    loadNamedPeople,
  };
}
