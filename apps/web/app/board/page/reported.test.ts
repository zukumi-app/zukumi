import { expect, it } from 'vitest';
import { comment, thread } from '~/comments/test-support';
import type { OpenReport } from '~/reports/use-reports';
import { boardObject } from '../test-support';
import { mayRemove } from './reported';

const objectReport = (
  props: { protected?: boolean; locked?: boolean },
  isHidden = false,
): OpenReport => ({
  ...{ id: 'report', type: 'object', isHidden },
  object: boardObject('note', props),
});
const commentReport = (author: string): OpenReport => ({
  ...{ id: 'report', type: 'comment', thread: thread() },
  comment: { ...comment({ author }), body: [{ type: 'text', text: 'Too loud' }] },
});

it.each([
  ['an object', objectReport({}), 'edit', true],
  ['an object that is hidden from others', objectReport({}, true), 'full', false],
  ['a locked object', objectReport({ locked: true }), 'full', false],
  ['a protected object and the right to edit', objectReport({ protected: true }), 'edit', false],
  ['a protected object and full access', objectReport({ protected: true }), 'full', true],
  ['the own comment', commentReport('mira'), 'comment', true],
  ['the comment of somebody else', commentReport('jonas'), 'edit', false],
  ['the comment of somebody else and full access', commentReport('jonas'), 'full', true],
] as const)(
  'with %s reported should offer to remove it only if allowed',
  (_case, report, right, may) => {
    expect(mayRemove(report, right, 'mira')).toBe(may);
  },
);
