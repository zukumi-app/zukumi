import type { Id } from '@zukumi/model';
import {
  workshopStateSchema,
  type AccessList,
  type BoardSharing,
  type FacilitatorsChange,
  type PersonRef,
  type WorkshopState,
} from '@zukumi/model/service';
import { request } from '../api/request';

/** Only with full access. Answers with the new state. */
export function saveFacilitators(board: Id, body: FacilitatorsChange): Promise<WorkshopState> {
  const path = `/api/boards/${board}/workshop/facilitators`;
  return request(workshopStateSchema, path, { method: 'PUT', body });
}

/**
 * People to choose from: they may edit, through an entry, a link or their team, or have been named
 * before. With full access nobody has to be named. Members of a team are only known one by one while
 * they are here.
 */
export function candidatesFrom(
  { entries, memberDefault }: AccessList,
  { people }: BoardSharing,
  { present, named }: Readonly<Record<'present' | 'named', readonly PersonRef[]>>,
  locale: string,
): PersonRef[] {
  const known = [...entries, ...people];
  const isKnown = new Set(known.map(({ person }) => person.id));
  const members = memberDefault === 'edit' ? present.filter(({ id }) => !isKnown.has(id)) : [];
  const editors = known.filter(({ right }) => right === 'edit').map(({ person }) => person);
  const byId = new Map([...editors, ...members, ...named].map((person) => [person.id, person]));
  return [...byId.values()].toSorted((a, b) => (a.name ?? '').localeCompare(b.name ?? '', locale));
}
