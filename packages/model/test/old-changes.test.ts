import { expect, it } from 'vitest';
import { acceptedBy } from '../src/test-support/applying.ts';
import { createNote, testId } from '../src/test-support/factories.ts';

/** Written by a tab that spoke protocol 5: a ticked item with bold text, and a line in Arabic. */
const update =
  'AQrd/o7mBABHAAADCXBhcmFncmFwaAcA3f6O5gQABgQA3f6O5gQBBEdsdWWG3f6O5gQFBGJvbGQEdHJ1ZYTd/o7mBAYFICgxNCmG3f6O5gQLBGJvbGQEbnVsbITd/o7mBAwJCti62LHYp9ihKADd/o7mBAAEbGlzdAF3BWNoZWNrKADd/o7mBAAFbGV2ZWwBfQEoAN3+juYEAAdjaGVja2VkAXgBAAEAAQ==';

// Whoever loads a new version sends what the tab before could not. Those changes stay the old ones.
it('ZUS-06 AK2: with changes waiting since the version before should still accept and understand them', () => {
  const note = testId(3);

  const { state } = acceptedBy(
    [],
    [createNote(note), { op: 'text', object: note, field: 'text', generation: note, update }],
  );

  expect(state.objects.get(note)?.texts).toMatchObject({
    text: {
      content: {
        content: [
          {
            attrs: { list: 'check', level: 1, checked: true },
            content: [{ text: 'Glue' }, { text: ' (14)', marks: [{ type: 'bold' }] }],
          },
          { content: [{ text: 'غراء' }] },
        ],
      },
    },
  });
});

it('ZUS-06 AK2: with a table waiting since the version before should accept it as it was made', () => {
  const table = testId(4);
  const props = {
    ...{ x: 0, y: 0, order: 'V00000', parent: null, groups: [] },
    ...{ locked: false, protected: false, header: true },
    [`rows/${testId(5)}`]: { rank: 'V00000', height: 48 },
    [`columns/${testId(6)}`]: { rank: 'V00000', width: 160 },
  };

  const { state } = acceptedBy([], [{ op: 'create', object: table, kind: 'table', props }]);

  expect(state.objects.get(table)?.props).toMatchObject(props);
});
