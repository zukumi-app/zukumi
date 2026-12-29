import { captionsOf, deleteOperations, type Id, type ObjectOf, type Point } from '@zukumi/model';
import type { Command, Tool } from '../contract.ts';
import { later } from '../later/index.ts';
import type { Acting } from './acting.ts';
import { moveOperations } from './commands.ts';
import { withPlacesOutside } from './dropping.ts';
import type { EditCommand } from './editing.ts';
import { openLevels } from './grouping.ts';
import type { Joining } from './joining.ts';
import type { Placing } from './placing.ts';
import type { Plans } from './plans.ts';
import type { Pointing } from './pointing.ts';
import { uncovered } from './uncovered.ts';

/** CSS pixels the view moves for a command that moves by one unit. */
const VIEW_STEP = 40;

type FocusType = 'focus_next' | 'focus_previous';
type OtherType = Exclude<Command['type'], FocusType>;
type CommandOf<Type extends Command['type']> = Command & { readonly type: Type };
type Handlers = { readonly [Type in OtherType]: (command: CommandOf<Type>) => void };

/** What commands are carried out with. */
interface Doers {
  readonly plans: Plans;
  readonly pointing: Pointing;
  readonly placing: Placing;
  readonly joining: Joining;
  /** Ends a gesture without a trace. */
  readonly abort: () => void;
  readonly setTool: (tool: Tool) => void;
}

/** The two others tell whether they could do anything. */
function isOther(command: Command): command is CommandOf<OtherType> {
  return command.type !== 'focus_next' && command.type !== 'focus_previous';
}

/** Carries out commands, which come from keys, menus and bars. */
export class Commanding {
  readonly #acting: Acting;
  readonly #doers: Doers;
  readonly #handlers: Handlers;

  constructor(acting: Acting, doers: Doers) {
    this.#acting = acting;
    this.#doers = doers;
    this.#handlers = {
      ...this.#choosing(),
      ...this.#holding(),
      ...this.#connecting(),
      ...this.#lines(),
      ...this.#changing(),
      ...this.#editing(),
    };
  }

  /** Returns false if the focus cannot move on. */
  run(command: Command): boolean {
    if (!isOther(command)) return this.#moveFocus(command.type === 'focus_next' ? 1 : -1);
    this.#act(command.type, command);
    return true;
  }

  #act<Type extends OtherType>(type: Type, command: CommandOf<Type>): void {
    this.#handlers[type](command);
  }

  #choosing(): Pick<
    Handlers,
    'select_all' | 'toggle_focused' | 'extend_focused' | 'open_focused' | 'cancel'
  > {
    const { selection, board } = this.#acting;
    return {
      select_all: () => {
        this.#selectAll();
      },
      toggle_focused: () => {
        selection.toggleFocus(false);
      },
      extend_focused: () => {
        selection.toggleFocus(true);
      },
      open_focused: () => {
        this.#openFocused();
      },
      cancel: () => {
        this.#cancel();
        board.settled();
      },
    };
  }

  /** Keys that count as long as they are held, and ways to use the pointer. */
  #holding(): Pick<Handlers, 'multi_select' | 'pick_objects' | 'hold_hand' | 'hold_room'> {
    const acting = this.#acting;
    const { pointing } = this.#doers;
    return {
      multi_select: ({ on }) => {
        acting.multiSelect = on;
      },
      pick_objects: ({ on }) => {
        acting.picks = on;
      },
      hold_hand: ({ on }) => {
        acting.handHeld = on;
        pointing.showCursor();
      },
      hold_room: ({ on }) => {
        acting.roomHeld = on;
        pointing.showCursor();
      },
    };
  }

  #connecting(): Pick<
    Handlers,
    | 'choose_end'
    | 'choose_caption'
    | 'add_caption'
    | 'reverse'
    | 'loosen_ends'
    | 'follow'
    | 'insert_step'
  > {
    const acting = this.#acting;
    const { placing, joining } = this.#doers;
    return {
      choose_end: ({ end }) => {
        const connector = this.#chosenConnector;
        if (connector !== null) acting.chosenPart = { object: connector.id, end };
      },
      choose_caption: () => {
        this.#chooseCaption();
      },
      add_caption: () => {
        const connector = this.#chosenConnector;
        if (connector === null) return;
        placing.addCaption(connector, ({ freeShare }) => freeShare(connector));
      },
      reverse: () => {
        this.#reverse();
      },
      loosen_ends: () => {
        this.#loosenEnds();
      },
      follow: ({ side }) => {
        const { onlySelected } = acting;
        if (onlySelected !== null) joining.follow(onlySelected, side);
      },
      insert_step: () => {
        joining.insertStep();
      },
    };
  }

  /** What counts for the chosen row or column of a table. */
  #lines(): Pick<Handlers, 'choose_line' | 'fit_line'> {
    const acting = this.#acting;
    return {
      choose_line: ({ line }) => {
        const { onlySelected } = acting;
        const isMeant = onlySelected !== null && line !== null;
        acting.chosenPart = isMeant ? { object: onlySelected, line } : null;
      },
      fit_line: () => {
        const { chosenLine, onlySelected } = acting;
        if (chosenLine === null || onlySelected === null) return;
        this.#doers.joining.fitLine(onlySelected, `size/${chosenLine}`);
      },
    };
  }

  #changing(): Pick<
    Handlers,
    'delete' | 'place_at_center' | 'nudge' | 'take_note' | 'frame_selection' | 'group'
  > {
    const acting = this.#acting;
    const { placing } = this.#doers;
    return {
      delete: () => {
        this.#delete();
      },
      place_at_center: () => {
        placing.placeAtCenter();
      },
      nudge: ({ dx, dy }) => {
        this.#nudge({ x: dx, y: dy });
      },
      take_note: () => {
        const { onlySelected } = acting;
        if (onlySelected !== null) placing.takeFrom(onlySelected);
      },
      frame_selection: () => {
        this.#frameSelection();
      },
      group: () => {
        this.#group();
      },
    };
  }

  /** Changes of the selected objects at once. */
  #editing(): Pick<Handlers, EditCommand['type']> {
    const edit = (command: EditCommand): void => {
      this.#edit(command);
    };
    return {
      align: edit,
      ungroup: edit,
      lock: edit,
      unlock: edit,
      distribute: edit,
      to_front: edit,
      to_back: edit,
      to_top: edit,
      to_bottom: edit,
      even_font_sizes: edit,
      resize: edit,
      turn_to: edit,
      move_to: edit,
    };
  }

  #selectAll(): void {
    const { scene, board, selection } = this.#acting;
    const isUncovered = uncovered(scene, board.settings.slide);
    const visible = scene.selectable.filter(({ rect }) => isUncovered(rect));
    selection.set(
      visible.map(({ object }) => object.id),
      'keyboard',
    );
  }

  #openFocused(): void {
    const { selection, isReadOnly, picks } = this.#acting;
    const { plans, joining, placing, abort } = this.#doers;
    const { focus } = selection;
    if (focus === null || isReadOnly) return;
    if (plans.gesture === 'connect') {
      if (joining.finishAt(focus)) abort();
      return;
    }
    if (picks) {
      this.#acting.emit({ type: 'pick', object: focus });
      return;
    }
    selection.set([focus], 'keyboard');
    placing.write(focus, 'end');
  }

  #cancel(): void {
    const acting = this.#acting;
    const { plans, abort, setTool } = this.#doers;
    if (acting.gestures.isActive) abort();
    else if (acting.hasChosenPart) acting.chosenPart = null;
    else if (plans.isOpen) plans.giveUp();
    else if (acting.tool !== 'select') setTool('select');
    else acting.selection.set([], 'keyboard');
  }

  /** The connector that is selected alone and can be changed. */
  get #chosenConnector(): ObjectOf<'connector'> | null {
    const object = this.#acting.resizable?.object;
    return object?.kind === 'connector' ? object : null;
  }

  #chooseCaption(): void {
    const connector = this.#chosenConnector;
    if (connector === null) return;
    const { chosenCaption } = this.#acting;
    const captions = captionsOf(connector);
    const chosen = captions.findIndex(({ field }) => field === chosenCaption);
    const next = captions[(chosen + 1) % captions.length];
    if (next === undefined) return;
    this.#acting.chosenPart = { object: connector.id, caption: next.field };
  }

  #reverse(): void {
    const acting = this.#acting;
    if (acting.isReadOnly) return;
    const free = acting.freeSelected;
    acting.withLaterWork(({ reverseOperations }) => {
      acting.commitSome(reverseOperations(free));
    });
  }

  #loosenEnds(): void {
    const acting = this.#acting;
    const { chosenEnd } = acting;
    if (acting.isReadOnly) return;
    const free = acting.freeSelected;
    acting.withLaterWork(({ loosenOperations }) => {
      acting.commitSome(loosenOperations(free, chosenEnd === null ? undefined : [chosenEnd]));
    });
  }

  #delete(): void {
    const acting = this.#acting;
    const { document, settings } = acting.board;
    if (this.#deletePart()) return;
    const saved = acting
      .movable(acting.selection.ids)
      .filter((id) => document.get(id) !== undefined);
    if (settings.readOnly || saved.length === 0) return;
    // Topics go with everything that belongs to them, or it would be scattered over the board.
    const gone = new Set(saved.flatMap((id) => [id, ...acting.scene.topicsBelow(id)]));
    const operations = deleteOperations(gone, document, (id) => acting.heightOf(id));
    acting.emit({
      type: 'commit',
      operations: withPlacesOutside(operations, acting.sceneFor(saved), gone),
      select: [],
    });
    acting.selection.set([], 'keyboard');
  }

  /** Returns whether a part of the selected object was meant instead of all of it. */
  #deletePart(): boolean {
    const acting = this.#acting;
    if (acting.hasLostPart) {
      // Whoever meant a part must not lose all of it. The next key means the object.
      acting.chosenPart = null;
      return true;
    }
    if (acting.chosenLine !== null) {
      acting.withLaterWork(({ deleteChosenLine }) => {
        deleteChosenLine(acting);
      });
      return true;
    }
    const { chosenCaption } = acting;
    const connector = this.#chosenConnector;
    if (chosenCaption === null || connector === null) return false;
    acting.chosenPart = null;
    acting.withLaterWork(({ captionRemoval }) => {
      const { operations, texts } = captionRemoval(connector, chosenCaption);
      acting.commit(operations, [connector.id], texts);
    });
    return true;
  }

  #nudge(by: Point): void {
    const acting = this.#acting;
    const { board, selection, viewport } = acting;
    if (this.#nudgePart(by)) return;
    const { ids } = selection;
    const [first, second] = ids;
    if (first === undefined) {
      viewport.camera.pan({ x: -by.x * VIEW_STEP, y: -by.y * VIEW_STEP });
      return;
    }
    if (second === undefined && this.#leadsToTopic(first, by)) return;
    const operations = moveOperations(board.document, acting.movable(ids), by);
    if (acting.isReadOnly || operations.length === 0) return;
    acting.commit(operations, ids);
    board.reveal(first);
  }

  /** Returns whether a part of the selected object was meant instead of all of it. */
  #nudgePart(by: Point): boolean {
    const acting = this.#acting;
    const { chosenEnd, chosenCaption, resizable } = acting;
    if (resizable === null) return false;
    if (acting.chosenLine !== null) {
      acting.withLaterWork(({ nudgeChosenLine }) => {
        nudgeChosenLine(acting, by);
      });
      return true;
    }
    if (chosenEnd !== null) {
      this.#doers.joining.nudgeEnd(resizable, chosenEnd, by);
      return true;
    }
    if (chosenCaption === null) return false;
    acting.withLaterWork(({ captionNudged }) => {
      acting.commitSome(captionNudged(resizable, chosenCaption, by));
    });
    return true;
  }

  /** The mind map decides where its topics are, so an arrow leads from one to the next. */
  #leadsToTopic(id: Id, towards: Point): boolean {
    const { scene, open, selection, board } = this.#acting;
    if (scene.get(id)?.object.kind !== 'mindmap_node') return false;
    const next = later().topicBeside(id, towards, open);
    if (next === undefined) return false;
    if (next !== null) {
      selection.set([next], 'keyboard');
      selection.follow(next);
      board.reveal(next);
      board.showFocus();
    }
    return true;
  }

  #edit(command: EditCommand): void {
    const acting = this.#acting;
    const { ids } = acting.selection;
    if (acting.isReadOnly) return;
    acting.withLaterWork(({ editOperations }) => {
      const { document } = acting.board;
      const operations = editOperations(command, new Set(ids), acting.sceneFor(ids), document);
      if (operations.length > 0) acting.commit(operations, ids);
    });
  }

  #group(): void {
    const acting = this.#acting;
    const { ids } = acting.selection;
    if (acting.isReadOnly) return;
    const [selected, id] = [new Set(ids), acting.newId()];
    const scene = acting.sceneFor(ids);
    const opened = openLevels(selected, scene);
    acting.withLaterWork(({ arrangeOperations }) => {
      const operations = arrangeOperations({ type: 'group', id }, selected, scene, opened);
      if (operations.length > 0) acting.emit({ type: 'commit', operations, select: [...ids] });
    });
  }

  #frameSelection(): void {
    const acting = this.#acting;
    const { readOnly, templates } = acting.board.settings;
    if (readOnly) return;
    const id = acting.newId();
    const command = { type: 'frame', id, template: templates.frame } as const;
    const selected = new Set(acting.selection.ids);
    // Around what only this person sees there is nothing to frame for others.
    acting.withLaterWork(({ arrangeOperations }) => {
      const operations = arrangeOperations(command, selected, acting.open);
      if (operations.length === 0) return;
      // The command itself says what the frame holds.
      acting.emit({ type: 'commit', operations, select: [id] });
      acting.selection.set([id], 'keyboard');
      this.#doers.placing.write(id, 'end');
    });
  }

  #moveFocus(step: 1 | -1): boolean {
    const { selection, viewport, scene, board } = this.#acting;
    const isUncovered = uncovered(scene, board.settings.slide);
    const next = selection.moveFocus(step, viewport.camera.visible, isUncovered);
    if (next === null) return false;
    board.reveal(next);
    board.showFocus();
    return true;
  }
}
