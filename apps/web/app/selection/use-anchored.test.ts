import type { BoardObject, DocumentView } from '@zukumi/model';
import { expect, it } from 'vitest';
import { computed, shallowRef } from 'vue';
import { boardObject, viewOf } from '../board/test-support';
import { useAnchored } from './use-anchored';

function anchoredOn(view: DocumentView | null, { mayProtect = false } = {}) {
  return useAnchored(
    computed(() => view),
    computed(() => mayProtect),
  );
}

/** An outer frame, a frame in it, and in that one a note with these properties. */
function nested(props: { protected?: boolean } = {}) {
  const outer = boardObject('frame');
  const inner = boardObject('frame', { parent: outer.id });
  const note = boardObject('note', { ...props, parent: inner.id });
  return { outer, inner, note, view: viewOf(outer, inner, note) };
}

it.each([
  [false, true],
  [true, false],
])(
  'ZFL-09 AK2: with something protected inside and the right to protect %s should keep both frames in place: %s',
  (mayProtect, expected) => {
    const { outer, inner, note, view } = nested({ protected: true });

    const { isAnchored } = anchoredOn(view, { mayProtect });

    expect([outer, inner, note].map(isAnchored)).toEqual([expected, expected, false]);
  },
);

it('WRK-13 AK4: with hidden contents inside should keep the frame around them even with full access', () => {
  const outer = boardObject('frame');
  const veiled = boardObject('frame', { parent: outer.id, isVeiled: true });

  const { isAnchored, holdsHidden } = anchoredOn(viewOf(outer, veiled), { mayProtect: true });

  expect([isAnchored(outer), holdsHidden(outer)]).toEqual([true, true]);
});

it('ZFL-09 AK2: with only something protected inside should not speak of hidden contents', () => {
  const { outer, view } = nested({ protected: true });

  const { isAnchored, holdsHidden } = anchoredOn(view);

  expect([isAnchored(outer), holdsHidden(outer)]).toEqual([true, false]);
});

it('ZFL-09 AK2: with the protected object taken out should let the frame go', () => {
  const { outer, inner, note, view } = nested({ protected: true });
  const shown = shallowRef(view);
  const { isAnchored } = useAnchored(
    computed(() => shown.value),
    computed(() => false),
  );
  const before = isAnchored(outer);

  shown.value = viewOf(outer, inner, {
    ...note,
    props: { ...note.props, parent: null },
  } as BoardObject);

  expect([before, isAnchored(outer)]).toEqual([true, false]);
});

it('ZFL-09 AK2: with full access taken away should keep the frame in place at once', () => {
  const { outer, view } = nested({ protected: true });
  const right = shallowRef(true);
  const { isAnchored } = useAnchored(
    computed(() => view),
    computed(() => right.value),
  );
  const before = isAnchored(outer);

  right.value = false;

  expect([before, isAnchored(outer)]).toEqual([false, true]);
});

it('ZFL-09 AK2: with no board yet should keep nothing in place', () => {
  const { isAnchored, holdsHidden } = anchoredOn(null);

  const frame = boardObject('frame');

  expect([isAnchored(frame), holdsHidden(frame)]).toEqual([false, false]);
});

it('Q-02: with every object asked about should go through the board once', () => {
  const frames = Array.from({ length: 50 }, () => boardObject('frame'));
  const view = viewOf(...frames);
  let rounds = 0;
  const { isAnchored } = anchoredOn({
    ...view,
    ids: () => {
      rounds += 1;
      return view.ids();
    },
  });

  frames.forEach(isAnchored);

  expect(rounds).toBe(1);
});
