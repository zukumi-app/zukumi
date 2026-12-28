import type { PersonRef } from '@zukumi/model/service';
import { expect, it, vi } from 'vitest';
import { NamedPeople, type PeopleSource } from './named-people';

const mira: PersonRef = { id: 'mira', name: 'Mira', color: 'ocean', label: null };
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

function open() {
  const source = {
    load: vi.fn<PeopleSource['load']>(() =>
      Promise.resolve({ people: [mira], assignable: [mira.id] }),
    ),
    changed: vi.fn<PeopleSource['changed']>(),
  };
  return { source, people: new NamedPeople(source) };
}

it('OBJ-09: with a name missing should ask once and tell when it is there', async () => {
  const { source, people } = open();

  const before = [people.find('mira'), people.find('mira')];
  await settle();

  expect(before).toEqual([null, null]);
  expect(source.load).toHaveBeenCalledOnce();
  expect(source.changed).toHaveBeenCalledOnce();
  expect(people.find('mira')).toEqual(mira);
});

it('OBJ-09: with an account nobody knows should not ask again and again', async () => {
  const { source, people } = open();
  people.find('gone');
  await settle();

  people.find('gone');

  expect(source.load).toHaveBeenCalledOnce();
  expect(source.changed).not.toHaveBeenCalled();
});

it('OBJ-09: with no connection should ask again later', async () => {
  const { source, people } = open();
  source.load.mockRejectedValueOnce(new Error('offline'));
  people.find('mira');
  await settle();

  people.find('mira');
  await settle();

  expect(people.find('mira')).toEqual(mira);
});

it('NOT-08 AK4: with an answer there should name everybody of it, and nobody before', async () => {
  const { people } = open();
  const before = [[...people.known], people.last];

  await people.all();

  expect(before).toEqual([[], { people: [], assignable: [] }]);
  expect([...people.known]).toEqual([mira]);
  expect(people.last).toEqual({ people: [mira], assignable: ['mira'] });
});
