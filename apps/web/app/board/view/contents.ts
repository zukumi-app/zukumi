import type { Template } from '@zukumi/model/service';
import { usePictures } from '~/media/use-pictures';
import { waitForField } from '~/loading/waiting-field';
import { useAskAgain } from '~/loading/use-ask-again';
import { showNotice } from '~/notice/notices';
import { useInserting } from '~/insert/use-inserting';
import { currentMe } from '~/session/session';
import { useBoardTemplates } from '~/templates/use-board-templates';
import { templatesFrom } from '~/toolbar/templates';
import type { BoardCore } from './core';

export interface BoardContentsPart {
  readonly pictures: ReturnType<typeof usePictures>;
  readonly templates: ReturnType<typeof useBoardTemplates>;
  readonly askAgain: ReturnType<typeof useAskAgain>;
  readonly insertTemplate: (template: Template) => Promise<void>;
}

/** Pictures and templates. */
export function useBoardContents(core: BoardCore): BoardContentsPart {
  const { props } = core;
  const { text } = core.tellers;
  const pictures = usePictures({
    board: props.board.id,
    person: currentMe.value?.person.id ?? '',
    canvasSize: core.elements.canvasSize,
    sessionState: core.state.sessionState,
    refused: (problem) => {
      showNotice({ text: text(`picture.refused.${problem}`) });
    },
    missing: (count) => {
      showNotice({ text: text('picture.missing', { count }) });
    },
    storageFailed: () => {
      showNotice({ text: text('picture.storage') });
    },
    askAgain: useAskAgain(),
  });
  const askAgain = useAskAgain();
  const templates = useBoardTemplates({
    board: props.board.id,
    desk: () => core.desk,
    inserted: ({ name }, hasAgenda) => {
      core.undoing.undoOffer.show(
        text(hasAgenda ? 'insert.templateWithAgenda' : 'insert.templateDone', { name }),
      );
    },
  });

  async function insertTemplate(template: Template): Promise<void> {
    await templates.insert(template);
    core.inserting.inserting.menu.value = null;
  }

  return { pictures, templates, askAgain, insertTemplate };
}

export interface BoardInsertingPart {
  readonly inserting: ReturnType<typeof useInserting>;
  readonly hasOffers: ComputedRef<boolean>;
}

/** Inserting building blocks. */
export function useBoardInserting(core: BoardCore): BoardInsertingPart {
  const { text } = core.tellers;
  const inserting = useInserting({
    board: () => core.desk,
    templates: () => templatesFrom(core.connection.requiredDefaults()),
    columnTitles: () => [text('kanban.todo'), text('kanban.doing'), text('kanban.finished')],
    chooseTool: (tool) => {
      core.act.act({ type: 'tool', tool });
    },
    choosePictures: core.contents.pictures.choose,
    chooseTemplate: () => {
      core.contents.templates.isOpen.value = true;
    },
    write: (object, field) => {
      core.placing.writeIn(object, field);
    },
    keepTyped: (object) =>
      waitForField(
        text('common.loading'),
        'keeps',
        () => core.writing.writing.object.value === object,
      ),
    measureRoom: () => {
      core.elements.measure();
      core.desk?.setObstacles(core.elements.obstacles.value);
    },
    explainPad: () => {
      showNotice({ text: text('notes.pad.hint') });
    },
    askAgain: core.contents.askAgain,
  });

  /** Only while the person looks at an empty board, never in the way of a tool or a panel. */
  const hasOffers = computed(
    () =>
      core.phase.mayEdit.value &&
      core.movable.isUntouched.value &&
      core.state.engineState.value?.tool === 'select' &&
      inserting.menu.value === null &&
      inserting.list.value === null,
  );

  return { inserting, hasOffers };
}
