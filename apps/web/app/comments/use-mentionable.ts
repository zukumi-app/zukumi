import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { readonly, shallowRef, type Ref } from 'vue';
import { ApiError } from '../api/request';
import { inviteToBoard } from '../access/routes';
import { loadPersons } from '../api/routes';
import { loadMentionable } from './routes';

export interface MentionablePorts {
  own: () => Id;
  /** Whether the person may give others access to the board. */
  mayInvite: () => boolean;
  present: () => readonly PersonRef[];
}

export interface Mentionable {
  readonly people: Readonly<Ref<readonly PersonRef[]>>;
  /** Without access. Only known to those who may give it. */
  readonly outsiders: Readonly<Ref<readonly PersonRef[]>>;
  load: () => Promise<void>;
  /** Gives the right to comment, unless the person has one already. Fails with the error of the request. */
  invite: (person: PersonRef) => Promise<void>;
}

/** Whom a comment can mention. */
export function useMentionable(board: Id, ports: MentionablePorts): Mentionable {
  const people = shallowRef<readonly PersonRef[]>([]);
  const outsiders = shallowRef<readonly PersonRef[]>([]);

  return {
    people: readonly(people),
    outsiders: readonly(outsiders),
    load: async () => {
      const answer = await loadMentionable(board).catch(() => null);
      // Without an answer, those who are here are better than nobody.
      people.value = answer ?? ports.present();
      outsiders.value = [];
      // Then nobody knows either who has no access.
      if (answer === null || !ports.mayInvite()) return;
      const known = new Set([ports.own(), ...people.value.map(({ id }) => id)]);
      const persons = await loadPersons().catch(() => []);
      outsiders.value = persons.filter(({ id }) => !known.has(id));
    },
    invite: async (person) => {
      const { right } = await inviteToBoard(board, { person: person.id, right: 'comment' });
      if (right === 'none') throw new ApiError('forbidden');
      outsiders.value = outsiders.value.filter(({ id }) => id !== person.id);
      people.value = [...people.value, person];
    },
  };
}
