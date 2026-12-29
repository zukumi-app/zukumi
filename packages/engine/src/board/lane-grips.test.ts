import type { BoardObject, LanesProps } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { changedObject, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

/** As the server gives them. Others do not count as entries. */
const ids = {
  one: '00000000-0000-4000-8000-000000000001',
  two: '00000000-0000-4000-8000-000000000002',
  three: '00000000-0000-4000-8000-000000000003',
};

const lane = (rank: number, size = 200) => ({ rank: `V0000${String(rank)}`, size });

/** Lies beside the note of the board, from 0, 100 on the screen. */
function lanes(props: Partial<LanesProps> = {}): BoardObject {
  return testObject('l', 'lanes', {
    ...{ x: -500, y: -200, length: 400 },
    [`lanes/${ids.one}`]: lane(1, 120),
    [`lanes/${ids.two}`]: lane(2, 120),
    [`lanes/${ids.three}`]: lane(3, 120),
    ...props,
  });
}

const noteIn = (id: string, y: number): BoardObject =>
  testObject(id, 'note', { x: -300, y, scale: 0.5, parent: 'l' });

/** One note in each of the first two lanes, and the lanes are selected. */
function board(props: Partial<LanesProps> = {}) {
  const tools = setUp(lanes(props), noteIn('first', -190), noteIn('second', -70));
  tools.selection.set(['l'], 'pointer');
  const drag = (from: readonly [number, number], to: readonly [number, number]): void => {
    tools.send('pointerdown', ...from);
    tools.send('pointermove', ...to);
    tools.send('pointerup', ...to);
  };
  return { ...tools, drag };
}

describe('the size of a lane', () => {
  it('OBJ-13 AK1, AK2: with its end dragged should save the size and what moves along in one step', () => {
    const { intents, drag } = board();

    drag([110, 220], [110, 260]);

    expect(intents).toEqual([
      {
        type: 'commit',
        operations: [
          { op: 'set', object: 'l', props: { [`lanes/${ids.one}`]: lane(1, 160) } },
          { op: 'set', object: 'second', props: { y: -30 } },
        ],
        select: ['l'],
      },
    ]);
  });

  it('OBJ-13 AK2: with the end still held should show the objects at their new place', () => {
    const { scene, intents, send } = board();
    send('pointerdown', 110, 220);

    send('pointermove', 110, 260);

    expect(scene.get('second')?.rect.y).toBe(-30);
    expect(scene.get('first')?.rect.y).toBe(-190);
    expect(intents).toEqual([]);
  });

  it('OBJ-13: with the end brought back should leave everything as it was', () => {
    const { scene, intents, send } = board();
    send('pointerdown', 110, 220);
    send('pointermove', 110, 260);

    send('pointermove', 110, 220);
    send('pointerup', 110, 220);

    expect(scene.get('second')?.rect.y).toBe(-70);
    expect(intents).toEqual([]);
  });

  it('OBJ-13: with the drag cancelled should leave no trace', () => {
    const { interaction, scene, intents, send } = board();
    send('pointerdown', 110, 220);
    send('pointermove', 110, 260);

    interaction.abort();

    expect([scene.get('l')?.box.height, scene.get('second')?.rect.y]).toEqual([360, -70]);
    expect(intents).toEqual([]);
  });

  it('OBJ-13 AK1: with the end dragged beyond the beginning should keep the least size', () => {
    const { intents, drag } = board();

    drag([110, 220], [110, 20]);

    expect(intents).toMatchObject([
      { operations: [{ props: { [`lanes/${ids.one}`]: lane(1, 40) } }, { object: 'second' }] },
    ]);
  });
});

describe('the order of lanes', () => {
  it('OBJ-13 AK1, AK2: with a lane dragged over half of the next one should exchange both', () => {
    const { intents, drag } = board();

    drag([12, 160], [12, 230]);

    expect(intents).toMatchObject([
      {
        type: 'commit',
        operations: [
          { object: 'l', props: { [`lanes/${ids.one}`]: { size: 120 } } },
          { object: 'first', props: { y: -70 } },
          { object: 'second', props: { y: -190 } },
        ],
      },
    ]);
  });

  it('OBJ-13: with a lane moved only a little should change nothing', () => {
    const { intents, drag } = board();

    drag([12, 160], [12, 200]);

    expect(intents).toEqual([]);
  });

  it('OBJ-13 AK1: with the last lane dragged to the top should come first', () => {
    const { scene, send } = board();
    send('pointerdown', 12, 400);

    send('pointermove', 12, 120);

    const lanesNow = scene.get('l')?.object;
    const three = lanesNow?.kind === 'lanes' ? lanesNow.props[`lanes/${ids.three}`] : undefined;
    expect(three?.rank).toBeDefined();
    expect((three?.rank ?? '') < 'V00001').toBe(true);
    expect(scene.get('first')?.rect.y).toBe(-70);
  });
});

describe('the length of lanes', () => {
  it('OBJ-13 AK1: with the end of the lanes dragged should make all of them longer', () => {
    const { intents, drag } = board();

    drag([400, 280], [460, 280]);

    expect(intents).toMatchObject([{ operations: [{ object: 'l', props: { length: 460 } }] }]);
  });
});

describe('grips', () => {
  it('OBJ-13: with rows should show which way each grip goes', () => {
    const { send, cursor } = board();

    const cursors = [
      [110, 220],
      [12, 160],
      [400, 280],
    ].map(([x = 0, y = 0]) => {
      send('pointermove', x, y);
      return cursor();
    });

    expect(cursors).toEqual(['ns-resize', 'grab', 'ew-resize']);
  });

  it('OBJ-13: with columns should size a lane from side to side', () => {
    const { intents, send, cursor, drag } = board({ direction: 'columns' });
    send('pointermove', 120, 150);
    const shown = cursor();

    drag([120, 150], [150, 150]);

    expect(shown).toBe('ew-resize');
    expect(intents).toMatchObject([
      {
        operations: [
          { object: 'l', props: { [`lanes/${ids.one}`]: lane(1, 150) } },
          { object: 'first', props: { x: -270 } },
          { object: 'second', props: { x: -270 } },
        ],
      },
    ]);
  });

  it('OBJ-13: with locked lanes should have none', () => {
    const { intents, drag } = board({ locked: true });

    drag([110, 220], [110, 260]);

    expect(intents.filter(({ type }) => type === 'commit')).toEqual([]);
  });
});

describe('protected objects in lanes', () => {
  const withProtected = (inLane: 'first' | 'second') => {
    const notes = [noteIn('first', -190), noteIn('second', -70)].map((note) =>
      note.id === inLane ? changedObject(note, { protected: true }) : note,
    );
    const tools = setUp(lanes(), ...notes);
    tools.selection.set(['l'], 'pointer');
    return tools;
  };

  it('ZFL-09 AK2: with one that had to move along should change nothing and say so before', () => {
    const { scene, intents, send, cursor } = withProtected('second');
    send('pointerdown', 110, 220);

    send('pointermove', 110, 260);
    const shown = cursor();
    send('pointerup', 110, 260);

    expect(shown).toBe('not-allowed');
    expect([scene.get('l')?.box.height, scene.get('second')?.rect.y]).toEqual([360, -70]);
    expect(intents).toEqual([]);
  });

  it('ZFL-09 AK2: with one that stays in its place should let the lane grow', () => {
    const { intents, send, cursor } = withProtected('first');
    send('pointerdown', 110, 220);

    send('pointermove', 110, 260);
    const shown = cursor();
    send('pointerup', 110, 260);

    expect(shown).toBe('ns-resize');
    expect(intents).toMatchObject([
      { operations: [{ object: 'l' }, { object: 'second', props: { y: -30 } }] },
    ]);
  });
});

describe('objects and lanes', () => {
  it('OBJ-13 AK2: with an object dropped into a lane should belong to the lanes', () => {
    const { intents, drag } = board({ ...{ length: 600 }, [`lanes/${ids.one}`]: lane(1, 300) });

    // The note reaches from 500, 300 to 700, 500 on the screen.
    drag([650, 450], [350, 260]);

    expect(intents).toMatchObject([
      { operations: [{ op: 'set', object: 'a', props: { parent: 'l' } }] },
    ]);
  });

  it('OBJ-13 AK2: with the lanes dragged by a title should take everything in them along', () => {
    const { intents, drag } = board();

    drag([90, 130], [90, 90]);

    expect(intents).toMatchObject([
      {
        operations: [
          { object: 'l', props: { x: -500, y: -240 } },
          { object: 'first', props: { x: -300, y: -230 } },
          { object: 'second', props: { x: -300, y: -110 } },
        ],
      },
    ]);
  });

  it('OBJ-13: with a marquee within a lane should select only what lies there', () => {
    const { selection, drag } = board();
    selection.set([], 'pointer');

    drag([230, 110], [270, 215]);

    expect(selection.ids).toEqual(['first']);
  });

  it('OBJ-13 AK3: with the lanes deleted should set free what lies in them', () => {
    const { interaction, intents } = board();

    interaction.run({ type: 'delete' });

    expect(intents).toMatchObject([
      {
        operations: [
          { op: 'set', object: 'first', props: { parent: null } },
          { op: 'set', object: 'second', props: { parent: null } },
          { op: 'delete', object: 'l' },
        ],
      },
    ]);
  });
});
