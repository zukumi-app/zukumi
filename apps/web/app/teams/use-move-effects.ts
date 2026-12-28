import type { PlacePreview } from '@zukumi/model/service';
import { usePersonName } from '~/people/use-person-name';

const namedPeople = 10;

/** Says in sentences who gains access by a move and who loses it. */
export function useMoveEffects(): (preview: PlacePreview) => string[] {
  const text = useText();
  const formats = useFormats();
  const personName = usePersonName();

  function namesOf(people: PlacePreview['gain'], count: number): string {
    const names = people.slice(0, namedPeople).map(personName);
    const more = count - names.length;
    if (more > 0) names.push(text('teams.move.more', { count: more }));
    return new Intl.ListFormat(formats.value).format(names);
  }

  return ({ gain, gainCount, lose, loseCount }) => {
    if (gainCount + loseCount === 0) return [text('teams.move.same')];
    return [
      ...(gainCount > 0
        ? [text('teams.move.gain', { count: gainCount, names: namesOf(gain, gainCount) })]
        : []),
      ...(loseCount > 0
        ? [text('teams.move.lose', { count: loseCount, names: namesOf(lose, loseCount) })]
        : []),
    ];
  };
}
