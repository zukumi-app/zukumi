import type { PlacePreview } from '@zukumi/model/service';
import { usePersonName } from '~/people/use-person-name';
import { changesAccess } from './changes-access';

const namedPeople = 10;

/** Says in sentences whose access changes by a move, and how. */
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

  return (preview) => {
    if (!changesAccess(preview)) return [text('teams.move.same')];
    const { gain, gainCount, lose, loseCount, shifts = [] } = preview;
    return [
      ...(gainCount > 0
        ? [text('teams.move.gain', { count: gainCount, names: namesOf(gain, gainCount) })]
        : []),
      ...(loseCount > 0
        ? [text('teams.move.lose', { count: loseCount, names: namesOf(lose, loseCount) })]
        : []),
      ...shifts.map(({ before, after, people, count }) =>
        text('teams.move.shift', {
          count,
          before: text(`share.rights.${before}`),
          after: text(`share.rights.${after}`),
          names: namesOf(people, count),
        }),
      ),
    ];
  };
}
