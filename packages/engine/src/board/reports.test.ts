import { describe, expect, it, vi } from 'vitest';
import type { EngineState } from '../contract.ts';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { directionOfContent, Reports } from './reports.ts';
import { range } from '../range.ts';

const state: EngineState = {
  tool: 'select',
  toolKept: false,
  selection: [],
  selectedBy: 'program',
  selectionBounds: null,
  canFormGrid: false,
  focus: null,
  gesture: 'none',
  view: { center: { x: 0, y: 0 }, zoom: 1 },
  goal: { center: { x: 0, y: 0 }, zoom: 1 },
  contentDirection: null,
  graphics: 'ok',
  webGpu: 'off',
};

function setUp() {
  const onState = vi.fn<(...given: unknown[]) => void>();
  const onIntent = vi.fn<(...given: unknown[]) => void>();
  return { onState, onIntent, reports: new Reports({ onState, onIntent }) };
}

describe('reports', () => {
  it('with the same state again should stay silent', () => {
    const { reports, onState } = setUp();
    reports.state({ ...state, selectionBounds: { x: 1, y: 2, width: 3, height: 4 } });

    reports.state({ ...state, selectionBounds: { x: 1, y: 2, width: 3, height: 4 } });

    expect(onState).toHaveBeenCalledOnce();
  });

  it('with another tool should tell it', () => {
    const { reports, onState } = setUp();
    reports.state(state);

    reports.state({ ...state, tool: 'note' });

    expect(onState).toHaveBeenLastCalledWith({ ...state, tool: 'note' });
  });

  it('ZFL-05 AK2: with a drag should tell the way and at most 500 objects', () => {
    const { reports, onIntent } = setUp();
    const objects = range(600).map((index) => String(index));

    reports.presence({ x: 1.4, y: 2.6 }, { objects, by: { x: 5, y: 6 } }, false);

    expect(onIntent).toHaveBeenCalledWith({
      type: 'presence',
      pointer: { x: 1, y: 3 },
      moving: { objects: objects.slice(0, 500), dx: 5, dy: 6 },
      isPointing: false,
    });
  });

  it('ZFL-02 AK2: with content to the lower right should point there', () => {
    const scene = new Scene(() => undefined);
    scene.load(new TestDocument(testObject('a', 'note', { x: 900, y: 900 })));

    expect(directionOfContent({ x: 0, y: 0 }, scene.layers)).toBeCloseTo(Math.PI / 4, 6);
  });

  it('ZFL-02 AK2: with contents in several directions should point to the closest', () => {
    const scene = new Scene(() => undefined);
    scene.load(
      new TestDocument(
        testObject('a', 'note', { x: 5_000, y: -100 }),
        testObject('b', 'note', { x: -100, y: 1_500 }),
        testObject('c', 'note', { x: -3_000, y: -100 }),
      ),
    );

    // Straight down.
    expect(directionOfContent({ x: 0, y: 0 }, scene.layers)).toBeCloseTo(Math.PI / 2, 6);
  });

  it('ZFL-02 AK2: with an empty board should point nowhere', () => {
    expect(directionOfContent({ x: 0, y: 0 }, [])).toBeNull();
  });
});
