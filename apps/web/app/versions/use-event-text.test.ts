import type { BoardHappening, PersonRef } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useEventText } from './use-event-text';

const emil: PersonRef = { id: 'emil', name: 'Emil', color: 'ocean', label: null };

beforeEach(() => {
  const text = (key: string, values: Record<string, unknown> = {}): string =>
    [key, ...Object.values(values)].join(' ');
  vi.stubGlobal('useText', () => text);
  vi.stubGlobal('useFormats', () => ref('en'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each<[BoardHappening, string]>([
  [{ kind: 'renamed', name: 'Plans' }, 'events.renamed Plans'],
  [{ kind: 'access_changed', right: 'edit' }, 'events.access.edit Emil'],
  [{ kind: 'access_changed', right: null }, 'events.access.removed Emil'],
  [{ kind: 'team_access_changed', right: 'none' }, 'events.team.none'],
  [{ kind: 'moved_to_team', right: 'edit' }, 'events.moved.edit'],
  [{ kind: 'taken_out_of_team' }, 'events.moved.out'],
  [{ kind: 'project_changed' }, 'events.moved.project'],
  [{ kind: 'link_created', right: 'view' }, 'events.link.view'],
  [{ kind: 'link_revoked' }, 'events.link.revoked'],
  [{ kind: 'round_started' }, 'events.round'],
  [{ kind: 'trashed' }, 'events.trashed'],
  [{ kind: 'taken_from_trash' }, 'events.untrashed'],
  [{ kind: 'version_kept', name: 'Milestone' }, 'events.versionKept Milestone'],
  [{ kind: 'version_kept', name: null }, 'events.versionKeptUnnamed'],
  [{ kind: 'vote_started', question: 'Which one?' }, 'events.vote Which one?'],
  [{ kind: 'vote_started', question: '' }, 'events.voteUnnamed'],
])('SVE-08 AK1: with %o should say %s', (happening, line) => {
  const textOf = useEventText();

  expect(textOf({ happening, person: emil })).toBe(line);
});

it('SVE-08 AK1: with a version restored should name the day it is from', () => {
  const textOf = useEventText();

  const line = textOf({
    happening: { kind: 'version_restored', madeAt: '2026-12-20T12:00:00.000Z' },
    person: emil,
  });

  expect(line).toMatch(/^events\.versionRestored .*20.*2026/);
});

it('SVE-08 AK1: with somebody who has left should not leave the name empty', () => {
  const textOf = useEventText();

  const line = textOf({ happening: { kind: 'access_changed', right: 'view' }, person: null });

  expect(line).toBe('events.access.view people.formerMember');
});
