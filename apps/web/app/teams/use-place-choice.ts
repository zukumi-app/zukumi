import type { Id } from '@zukumi/model';
import type { PlaceChoice, Project } from '@zukumi/model/service';
import { loadProjects } from './routes';
import { useStanding } from './use-standing';
import { byProjectName, knownTeams } from './use-teams';

const none = 'none';

interface Item {
  readonly value: string;
  readonly label: string;
}

export interface PlaceChoiceState {
  /** Team or `personal`. */
  readonly place: Readonly<Ref<string>>;
  readonly placeItems: ComputedRef<Item[]>;
  readonly project: Ref<string>;
  readonly projectItems: ComputedRef<Item[]>;
  /** Of the chosen team, `null` until they are loaded. */
  readonly projects: Readonly<Ref<readonly Project[] | null>>;
  readonly choice: ComputedRef<PlaceChoice>;
  readonly choosePlace: (chosen: string) => void;
}

/** Projects of the chosen team, `null` until they are loaded. */
function useProjectsOf(
  place: Readonly<Ref<Id>>,
  onProblem: (error: unknown) => void,
): Readonly<Ref<readonly Project[] | null>> {
  const projects = shallowRef<readonly Project[] | null>(null);
  watch(
    place,
    async (team) => {
      projects.value = null;
      if (team === 'personal') return;
      try {
        const loaded = await loadProjects(team);
        if (place.value === team) projects.value = loaded;
      } catch (error) {
        onProblem(error);
      }
    },
    { immediate: true },
  );
  return projects;
}

/** Where the person could take boards. Reports if the projects of a team cannot be loaded. */
export function usePlaceChoice(
  first: PlaceChoice,
  onProblem: (error: unknown) => void,
): PlaceChoiceState {
  const { locale } = useI18n();
  const text = useText();
  const standingOf = useStanding();
  const place = shallowRef<Id>(first.type === 'team' ? first.team : 'personal');
  const project = shallowRef<Id>(first.type === 'team' ? (first.project ?? none) : none);
  const projects = useProjectsOf(place, onProblem);

  return {
    place,
    placeItems: computed(() => [
      { value: 'personal', label: text('place.personal') },
      ...knownTeams.value
        .filter((team) => standingOf(team).mayAddBoards)
        .map(({ id, name }) => ({ value: id, label: name })),
    ]),
    project,
    projectItems: computed(() => [
      { value: none, label: text('teams.move.noProject') },
      ...(projects.value ?? [])
        .toSorted(byProjectName(locale.value))
        .map(({ id, name }) => ({ value: id, label: name })),
    ]),
    projects,
    choice: computed(() =>
      place.value === 'personal'
        ? { type: 'personal' }
        : {
            type: 'team',
            team: place.value,
            project: project.value === none ? null : project.value,
          },
    ),
    choosePlace: (chosen) => {
      place.value = chosen;
      project.value = none;
    },
  };
}
