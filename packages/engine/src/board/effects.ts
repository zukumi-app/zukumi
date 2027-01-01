import { limits, withContent, type Id } from '@zukumi/model';
import type { Effect } from '../tools/tool.ts';
import type { Acting } from './acting.ts';
import type { Erasing } from './erasing.ts';
import type { LateJoining } from './late-joining.ts';
import type { Placing } from './placing.ts';
import type { Plans } from './plans.ts';

type EffectByType = { readonly [Type in Effect['type']]: Extract<Effect, { type: Type }> };
type Handlers = { readonly [Type in Effect['type']]: (effect: EffectByType[Type]) => void };

/** What effects are carried out with. */
interface Doers {
  readonly plans: Plans;
  readonly placing: Placing;
  readonly joining: LateJoining;
}

/** Carries out what gestures want to happen. */
export class Effects {
  readonly #acting: Acting;
  #erasing: Erasing | null = null;
  readonly #handlers: Handlers;

  constructor(acting: Acting, doers: Doers) {
    this.#acting = acting;
    this.#handlers = {
      ...this.#viewing(),
      ...this.#passingOn(),
      ...this.#holding(doers),
      ...this.#giving(),
      ...this.#reshaping(doers),
      ...this.#connecting(doers),
      ...this.#leading(doers),
      ...this.#choosingParts(doers),
      ...this.#drawing(doers),
      ...this.#makingRoom(doers),
    };
  }

  perform(effects: readonly Effect[]): void {
    const acting = this.#acting;
    for (const effect of effects) {
      if ('guides' in effect) acting.guides = effect.guides;
      this.#carryOut(effect.type, effect);
    }
    if (acting.gestures.isActive) return;
    acting.guides = [];
    acting.aimedAt = null;
  }

  #carryOut<Type extends Effect['type']>(type: Type, effect: EffectByType[Type]): void {
    this.#handlers[type](effect);
  }

  #viewing(): Pick<Handlers, 'pan' | 'zoom' | 'marquee' | 'point' | 'select'> {
    const acting = this.#acting;
    const { camera } = acting.viewport;
    return {
      pan: ({ by }) => {
        camera.pan(by);
      },
      zoom: ({ factor, anchor }) => {
        camera.zoom(factor, anchor);
      },
      marquee: ({ area }) => {
        acting.marquee = area;
      },
      point: ({ places }) => {
        // A finger hovers nowhere before it moves.
        acting.hoverPoint = acting.lastInput?.at ?? null;
        acting.board.point(places);
      },
      select: ({ objects }) => {
        acting.selection.set(objects, 'pointer');
      },
    };
  }

  /** What the page takes care of. */
  #passingOn(): Pick<
    Handlers,
    'menu' | 'comment' | 'check' | 'pick' | 'choose_assignee' | 'take_assignee'
  > {
    const acting = this.#acting;
    return {
      menu: ({ at }) => {
        acting.openMenu(at);
      },
      comment: ({ at, object }) => {
        acting.emit({ type: 'comment', at, object });
        acting.putToolAway();
      },
      check: ({ object, field, paragraph, checked }) => {
        acting.emit({ type: 'check', object, field, paragraph, checked: !checked });
      },
      pick: (effect) => {
        acting.emit(effect);
      },
      choose_assignee: (effect) => {
        acting.emit(effect);
      },
      take_assignee: (effect) => {
        acting.emit(effect);
      },
    };
  }

  #holding({
    placing,
  }: Doers): Pick<Handlers, 'lift' | 'carry' | 'lay_down' | 'put_back' | 'offer' | 'withdraw'> {
    const { selection, hand, previews } = this.#acting;
    return {
      lift: ({ objects }) => {
        selection.set(objects, 'pointer');
        hand.lift(this.#withWhatTheyHold(objects));
      },
      carry: ({ by, copies }) => {
        hand.carry(by, copies);
      },
      lay_down: () => {
        placing.layDown();
      },
      put_back: () => {
        hand.release();
      },
      offer: ({ template, at }) => {
        const { object, isNew, by } = previews.offer(template, at);
        if (isNew) hand.lift([object]);
        hand.carry(by);
      },
      withdraw: () => {
        hand.release();
        previews.withdraw();
      },
    };
  }

  #giving(): Pick<Handlers, 'aim' | 'give'> {
    const acting = this.#acting;
    return {
      aim: ({ object }) => {
        acting.aimedAt = object;
      },
      give: ({ figure, object }) => {
        // Somebody else may have deleted it meanwhile.
        const given = acting.scene.get(figure)?.object;
        if (given?.kind !== 'person_figure') return;
        acting.emit({ type: 'give', person: given.props.person, object });
      },
    };
  }

  #withWhatTheyHold(objects: readonly Id[]): Set<Id> {
    return withContent(this.#acting.movable(objects), this.#acting.board.document);
  }

  #reshaping({
    joining,
  }: Doers): Pick<
    Handlers,
    'reshape' | 'scale' | 'rearrange' | 'fit_line' | 'finish_reshape' | 'cancel_reshape'
  > {
    const acting = this.#acting;
    const { previews } = acting;
    return {
      reshape: ({ object, box }) => {
        acting.withLaterWork((work) => {
          previews.reshape(object, box, work);
        });
      },
      scale: ({ from, to }) => {
        // By the time the code is there, something else may be selected.
        const ids = [...this.#withWhatTheyHold(acting.selection.ids)];
        acting.withLaterWork((work) => {
          previews.scale(ids, { from, to }, work);
        });
      },
      rearrange: (effect) => {
        joining.use((ready) => {
          ready.rearrange(effect);
        });
      },
      fit_line: ({ object, grip }) => {
        joining.use((ready) => {
          ready.fitLine(object, grip);
        });
      },
      finish_reshape: () => {
        acting.withLaterWork(() => {
          acting.saveReshaped();
        });
      },
      cancel_reshape: () => {
        acting.withLaterWork(() => {
          previews.finishReshape();
        });
      },
    };
  }

  #connecting({
    joining,
  }: Doers): Pick<Handlers, 'connect' | 'finish_connect' | 'cancel_connect' | 'follow'> {
    return {
      connect: (effect) => {
        joining.use((ready) => {
          ready.connect(effect.from, effect.to, effect);
        });
      },
      finish_connect: ({ at }) => {
        joining.use((ready) => {
          ready.finish(at);
        });
      },
      cancel_connect: () => {
        joining.use((ready) => {
          ready.cancel();
        });
      },
      follow: ({ object, side }) => {
        joining.use((ready) => {
          ready.follow(object, side);
        });
      },
    };
  }

  /** Changes of a connector that is there. */
  #leading({
    joining,
  }: Doers): Pick<Handlers, 'reconnect' | 'lead_line' | 'remove_point' | 'loosen'> {
    return {
      reconnect: (effect) => {
        joining.use((ready) => {
          ready.reconnect(effect);
        });
      },
      lead_line: (effect) => {
        joining.use((ready) => {
          ready.leadLine(effect);
        });
      },
      remove_point: ({ object, point }) => {
        joining.use((ready) => {
          ready.removePoint(object, point);
        });
      },
      loosen: ({ object, end }) => {
        joining.use((ready) => {
          ready.loosen(object, end);
        });
      },
    };
  }

  #choosingParts({
    joining,
  }: Doers): Pick<
    Handlers,
    'choose_end' | 'choose_point' | 'choose_caption' | 'move_caption' | 'choose_line'
  > {
    const acting = this.#acting;
    return {
      choose_end: ({ object, end }) => {
        acting.chosenPart = { object, end };
      },
      choose_point: ({ object, point }) => {
        acting.chosenPart = { object, point };
      },
      choose_caption: ({ object, field }) => {
        acting.chosenPart = { object, caption: field };
      },
      choose_line: ({ object, line }) => {
        acting.chosenPart = { object, line };
      },
      move_caption: (effect) => {
        joining.use((ready) => {
          ready.moveCaption(effect);
        });
      },
    };
  }

  #drawing({
    placing,
  }: Doers): Pick<
    Handlers,
    'write' | 'place' | 'draw' | 'create' | 'erase' | 'finish_erase' | 'cancel_erase'
  > {
    const { previews, board } = this.#acting;
    return {
      write: ({ object, at }) => {
        placing.write(object, at);
      },
      place: ({ template, at }) => {
        placing.place(template, at);
      },
      draw: ({ template, corner }) => {
        previews.draw(template, corner);
      },
      create: ({ template, corner }) => {
        placing.create(template, corner, { id: previews.withdraw()?.object });
      },
      erase: (effect) => {
        this.#withEraser((erasing) => {
          erasing.add(effect, board.settings.eraser);
          previews.erase(erasing.touched.keys(), erasing.remains());
        });
      },
      finish_erase: () => {
        this.#withEraser((erasing) => {
          this.#finishErasing(erasing);
        });
      },
      cancel_erase: () => {
        this.#withEraser((erasing) => {
          erasing.cancel();
          previews.erase([], []);
        });
      },
    };
  }

  #withEraser(act: (erasing: Erasing) => void): void {
    this.#acting.withLaterWork(({ Erasing: Eraser }) => {
      this.#erasing ??= new Eraser(this.#acting.scene);
      act(this.#erasing);
    });
  }

  #finishErasing(erasing: Erasing): void {
    const acting = this.#acting;
    const onlyIf = [...erasing.touched.keys()].slice(0, limits.presenceObjects);
    const operations = erasing.finish(() => acting.newId());
    acting.previews.erase([], []);
    if (operations.length === 0) return;
    acting.emit({ type: 'commit', operations, select: [], onlyIf });
  }

  #makingRoom({
    plans,
  }: Doers): Pick<
    Handlers,
    'open_room' | 'room_for_note' | 'widen_room' | 'finish_room' | 'cancel_room'
  > {
    return {
      open_room: ({ axis, line }) => {
        plans.withRoom((room) => {
          room.start(axis, line);
        });
      },
      room_for_note: ({ at }) => {
        plans.withRoom((room) => {
          room.makeForNote(at);
        });
      },
      widen_room: ({ distance, isExact }) => {
        plans.withRoom((room) => {
          room.widen(distance, isExact);
        });
      },
      finish_room: () => {
        plans.withRoom((room) => {
          room.finish();
        });
      },
      cancel_room: () => {
        plans.withRoom((room) => {
          room.cancel();
        });
      },
    };
  }
}
