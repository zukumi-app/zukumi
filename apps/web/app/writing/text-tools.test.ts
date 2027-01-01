import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { toolOf, toolsFor } from './text-tools';

it('OBJ-05 AK5: with the title of a frame should offer no lists', () => {
  expect(toolsFor(boardObject('frame'), 'text')).not.toContain('list');
  expect(toolsFor(boardObject('note'), 'text')).toContain('list');
});

it('with a text whose signs have a meaning should offer nothing that they do not say', () => {
  expect(toolsFor(boardObject('text', { readAs: 'markdown' }), 'text')).toEqual(['form']);
});

it.each([
  [{ type: 'bold' }, 'switches'],
  [{ type: 'indent' }, 'list'],
  [{ type: 'link', href: null }, 'link'],
  [{ type: 'direction', direction: 'rtl' }, null],
] as const)('OBJ-05 AK5: with the command %o should belong to %s', (command, tool) => {
  expect(toolOf(command)).toBe(tool);
});
