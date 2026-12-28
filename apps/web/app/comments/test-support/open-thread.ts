import type { ThreadAnchor } from '@zukumi/model/service';
import { computed, nextTick, reactive, shallowRef, watch } from 'vue';
import { expect, vi } from 'vitest';
import * as api from '../../api/routes';
import { meOf, preferencesOf, signedIn } from '../../session/test-support';
import { copyWhenReady } from '../../sharing/clipboard';
import * as routes from '../routes';
import { jonas, mira, thread } from '../test-support';
import type { ThreadsMessage } from '../use-comments';
import type { CommentPorts, BoardComments } from '../board-comments';

export const server = vi.mocked(routes);

export const middle: ThreadAnchor = { type: 'point', at: { x: 7, y: 7 } };

export const navigateTo = vi.fn(() => Promise.resolve());

export let route: { hash: string };

export type Session = CommentPorts['session']['value'];

export const live: Session = { connection: { type: 'live' }, people: [] };

export function preparePage(): () => void {
  vi.resetAllMocks();
  signedIn.value = meOf({ person: mira, preferences: preferencesOf({ showComments: true }) });
  route = reactive({ hash: '' });
  // The framework offers these without an import.
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('watch', watch);
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'problem');
  vi.stubGlobal('useRoute', () => route);
  vi.stubGlobal('navigateTo', navigateTo);
  vi.stubGlobal('sessionStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  server.markAsRead.mockResolvedValue(undefined);
  server.loadMentionable.mockResolvedValue([jonas]);
  vi.mocked(api.loadPersons).mockResolvedValue([]);
  vi.mocked(copyWhenReady).mockResolvedValue(true);
  return () => {
    vi.unstubAllGlobals();
  };
}

/** Mira has the thread open. */
export async function openThread(isIncognito = shallowRef(false)): Promise<BoardComments> {
  server.loadComments.mockResolvedValue({ threads: [thread()], people: [jonas], readUntil: {} });
  const { useBoardComments } = await import('../board-comments');
  const session = shallowRef<Session>(live);
  const handle = shallowRef({ reveal: () => undefined, placeFor: () => middle });
  const comments = useBoardComments('board', {
    session,
    right: shallowRef('full' as const),
    handle,
    isIncognito,
  });
  comments.receive({ type: 'notified', unread: 0 });
  await vi.waitFor(() => {
    expect(comments.threads.value).not.toBeNull();
  });
  comments.open('thread');
  await nextTick();
  return comments;
}

export const gone: ThreadsMessage = {
  type: 'threads',
  threads: [],
  removed: ['thread'],
  people: [],
};

/** The board with these threads, none of them open. */
export async function loadedWith(...threads: ReturnType<typeof thread>[]): Promise<BoardComments> {
  const comments = await openThread();
  comments.close();
  comments.receive({ type: 'threads', threads, removed: [], people: [] });
  return comments;
}
