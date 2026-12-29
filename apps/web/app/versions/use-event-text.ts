import type { BoardEvent } from '@zukumi/model/service';
import { usePersonName } from '~/people/use-person-name';
import { useMoment } from './use-moment';

type Happening = BoardEvent['happening'];
type TextFor<Kind> = (happening: Extract<Happening, { kind: Kind }>, person: string) => string;
type Texts = { readonly [Kind in Happening['kind']]: TextFor<Kind> };

/** What has happened, as a line without who has done it. */
export function useEventText(): (event: Pick<BoardEvent, 'happening' | 'person'>) => string {
  const text = useText();
  const personName = usePersonName();
  const momentOf = useMoment();
  const texts: Texts = {
    renamed: ({ name }) => text('events.renamed', { name }),
    access_changed: ({ right }, person) => text(`events.access.${right ?? 'removed'}`, { person }),
    team_access_changed: ({ right }) => text(`events.team.${right}`),
    moved_to_team: ({ right }) => text(`events.moved.${right}`),
    taken_out_of_team: () => text('events.moved.out'),
    project_changed: () => text('events.moved.project'),
    link_created: ({ right }) => text(`events.link.${right}`),
    link_revoked: () => text('events.link.revoked'),
    version_kept: ({ name }) =>
      name === null ? text('events.versionKeptUnnamed') : text('events.versionKept', { name }),
    version_restored: ({ madeAt }) => text('events.versionRestored', { date: momentOf(madeAt) }),
    round_started: () => text('events.round'),
    vote_started: ({ question }) =>
      question === '' ? text('events.voteUnnamed') : text('events.vote', { question }),
    trashed: () => text('events.trashed'),
    taken_from_trash: () => text('events.untrashed'),
  };
  return ({ happening, person }) =>
    textOf(texts, happening, person === null ? text('people.formerMember') : personName(person));
}

function textOf<Kind extends Happening['kind']>(
  texts: { readonly [Name in Kind]: TextFor<Name> },
  happening: Extract<Happening, { kind: Kind }>,
  person: string,
): string {
  return texts[happening.kind](happening, person);
}
