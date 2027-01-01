import { defineAsyncComponent, h, onScopeDispose, type Component } from 'vue';
import { loadIcons } from '../look/icon-paths';
import { loaderOf } from './async-loader';
import { watchUse } from './button-in-use';
import { untilLoaded } from './retry';
import { loadInSpareTime } from './spare-time';
import { useAskAgain } from './use-ask-again';
import { useLaterTexts } from './use-later-texts';
import WaitingField from './WaitingField.vue';

type Load<T> = () => Promise<{ default: T }>;

/** Afterwards the part shows in the same moment as what is around it. */
function readyToShow(part: Component): Promise<unknown> {
  return loaderOf(part)();
}

function withMeanwhile<T extends Component>(loader: Load<T>, loadingComponent: Component): T {
  return defineAsyncComponent({
    loader,
    loadingComponent,
    delay: 0,
    // Otherwise the page would wait for it.
    suspensible: false,
  });
}

/** Somebody at the button in its place gets to finish the click first. */
function inPlaceOf<T extends Component>(meanwhile: Component, loader: Load<T>): T {
  const { listeners, untilLeft } = watchUse();
  return withMeanwhile(
    async () => {
      const loaded = await loader();
      await untilLeft();
      return loaded;
    },
    () => h(meanwhile, listeners),
  );
}

export interface LaterParts {
  /** A button in its place meanwhile keeps what is beside it from moving, and stays while in use. */
  part: <T extends Component>(load: Load<T>, meanwhile?: Component) => T;
  /**
   * For a part that people need within the first seconds. All of them load together and do not wait
   * for spare time.
   */
  soonPart: <T extends Component>(load: Load<T>) => T;
  /** For a part with others in it, which would otherwise appear one after the other. */
  partWith: <T extends Component>(load: Load<T>, others: () => readonly Component[]) => T;
  /** For a part that few people open. It only loads when somebody does, and the page never waits. */
  rarePart: <T extends Component>(load: Load<T>) => T;
  /**
   * For a part that takes the focus into a field. What somebody types before that is kept, after
   * Escape only for a part that remembers it as well.
   */
  partWithField: <T extends Component>(load: Load<T>, options?: { keepsText: boolean }) => T;
  /** To be called with the first picture of the page. */
  loadSoon: () => void;
  /** To be called once the page is of use without them. */
  loadAhead: () => void;
}

/** Parts of a page that nobody needs for the first click. They appear together with the later texts and icons. */
export function useLaterParts(): LaterParts {
  const askAgain = useAskAgain();
  const laterTexts = useLaterTexts();
  const loads: (() => Promise<unknown>)[] = [];
  const soon: (() => Promise<unknown>)[] = [];
  let stop = (): void => undefined;
  onScopeDispose(() => {
    stop();
  });

  function complete<T>(load: Load<T>): Load<T> {
    return untilLoaded(async () => {
      const [part] = await Promise.all([load(), laterTexts(), loadIcons()]);
      return part;
    }, askAgain);
  }

  return {
    part: (load, meanwhile) => {
      loads.push(load);
      const loader = complete(load);
      return meanwhile === undefined ? defineAsyncComponent(loader) : inPlaceOf(meanwhile, loader);
    },
    soonPart: (load) => {
      soon.push(load);
      return defineAsyncComponent(complete(load));
    },
    partWith: (load, others) => {
      loads.push(load);
      return defineAsyncComponent(
        complete(async () => {
          const loaded = await load();
          await Promise.all(others().map(readyToShow));
          return loaded;
        }),
      );
    },
    rarePart: (load) => defineAsyncComponent({ loader: complete(load), suspensible: false }),
    partWithField: (load, { keepsText } = { keepsText: false }) => {
      loads.push(load);
      return withMeanwhile(complete(load), () => h(WaitingField, { keepsText }));
    },
    loadSoon: () => {
      // Whoever opens a part loads it again and hears about a failure then.
      for (const load of [...soon, laterTexts, loadIcons]) void load().catch(() => undefined);
    },
    loadAhead: () => {
      stop();
      stop = loadInSpareTime(loads);
    },
  };
}
