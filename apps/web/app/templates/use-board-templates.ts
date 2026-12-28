import type { Id } from '@zukumi/model';
import { shallowRef, type ShallowRef } from 'vue';
import { loadEngineParts } from '../board/engine-parts';
import type { BoardSession } from '../connection/board-session';
import type { OfferedTemplate } from './template-list';

interface TemplateBoard {
  readonly session: Pick<BoardSession, 'expect' | 'takeOver'> | null;
  showReadably: (objects: readonly Id[]) => void;
}

export interface TemplateSurroundings {
  readonly board: Id;
  desk: () => TemplateBoard | null;
  inserted: (template: OfferedTemplate, hasAgenda: boolean) => void;
}

/** Puts templates next to what is on the board. The server decides which parts are protected. */
export function useBoardTemplates({ board, desk, inserted }: TemplateSurroundings): {
  isOpen: ShallowRef<boolean>;
  insert: (template: OfferedTemplate) => Promise<void>;
} {
  const isOpen = shallowRef(false);
  // Stays the same until it worked, so that a second attempt adds nothing twice.
  let attempt: { template: string; key: Id } | null = null;

  async function insert(template: OfferedTemplate): Promise<void> {
    const [{ insertTemplate }, { idOf }] = await Promise.all([
      import('./routes'),
      import('./template-list'),
      loadEngineParts(),
    ]);
    if (attempt?.template !== idOf(template)) {
      attempt = { template: idOf(template), key: crypto.randomUUID() };
    }
    desk()?.session?.expect(attempt.key);
    const { objects, hasAgenda } = await insertTemplate(board, template, attempt.key);
    attempt = null;
    isOpen.value = false;
    const arrival = desk()?.session?.takeOver(objects);
    void arrival?.then(() => {
      desk()?.showReadably(objects);
      // Before that, undo would take back something else.
      inserted(template, hasAgenda);
    });
  }

  return { isOpen, insert };
}
