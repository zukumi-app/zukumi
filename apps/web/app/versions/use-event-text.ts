import type { BoardEvent } from '@zukumi/model';
import { usePersonName } from '~/people/use-person-name';
import { useMoment } from './use-moment';

/** What has happened, as a line without who has done it. */
export function useEventText(): (event: Pick<BoardEvent, 'happening' | 'person'>) => string {
  const text = useText();
  const personName = usePersonName();
  const momentOf = useMoment();
  return ({ happening, person: about }) => {
    const person = about === null ? text('people.formerMember') : personName(about);
    switch (happening.kind) {
      case 'renamed':
        return text('events.renamed', { name: happening.name });
      case 'access_changed':
        return text(`events.access.${happening.right ?? 'removed'}`, { person });
      case 'team_access_changed':
        return text(`events.team.${happening.right}`);
      case 'moved_to_team':
        return text(`events.moved.${happening.right}`);
      case 'taken_out_of_team':
        return text('events.moved.out');
      case 'project_changed':
        return text('events.moved.project');
      case 'link_created':
        return text(`events.link.${happening.right}`);
      case 'link_revoked':
        return text('events.link.revoked');
      case 'version_kept':
        return happening.name === null
          ? text('events.versionKeptUnnamed')
          : text('events.versionKept', { name: happening.name });
      case 'version_restored':
        return text('events.versionRestored', { date: momentOf(happening.madeAt) });
      case 'round_started':
        return text('events.round');
      case 'vote_started':
        return text('events.vote', { question: happening.question });
      case 'trashed':
        return text('events.trashed');
      case 'taken_from_trash':
        return text('events.untrashed');
    }
  };
}
