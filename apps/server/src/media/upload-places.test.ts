import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { UploadPlaces, uploadsAtOnce } from './upload-places.ts';

const { perPerson, perInstance } = uploadsAtOnce;

/** Takes places and gives them back when told to. */
function takePlaces(places: UploadPlaces, people: readonly string[]) {
  const end = Promise.withResolvers<string>();
  const uploads = people.map((person) => places.during(person, () => end.promise));
  return { uploads, end };
}

it('B8: with all places of a person taken should refuse only this person', async () => {
  const places = new UploadPlaces();
  const [person, other] = [randomUUID(), randomUUID()];
  const { uploads, end } = takePlaces(places, Array<string>(perPerson).fill(person));

  const refused = places.during(person, () => Promise.resolve('stored'));

  await expect(refused).rejects.toMatchObject({ code: 'rate_limited' });
  await expect(places.during(other, () => Promise.resolve('stored'))).resolves.toBe('stored');
  end.resolve('stored');
  await Promise.all(uploads);
});

it('B8: with all places of the instance taken should refuse everybody', async () => {
  const places = new UploadPlaces();
  const { uploads, end } = takePlaces(
    places,
    Array.from({ length: perInstance }, () => randomUUID()),
  );

  const refused = places.during(randomUUID(), () => Promise.resolve('stored'));

  await expect(refused).rejects.toMatchObject({ code: 'rate_limited' });
  end.resolve('stored');
  await Promise.all(uploads);
});

it.each(['finished', 'failed'])(
  'B8: with uploads %s should give their places back',
  async (how) => {
    const places = new UploadPlaces();
    const person = randomUUID();
    const { uploads, end } = takePlaces(places, Array<string>(perPerson).fill(person));
    if (how === 'finished') end.resolve('stored');
    else end.reject(new Error('broken off'));
    await Promise.allSettled(uploads);

    const next = takePlaces(places, Array<string>(perPerson).fill(person));

    next.end.resolve('stored');
    await expect(Promise.all(next.uploads)).resolves.toHaveLength(perPerson);
  },
);
