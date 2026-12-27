import { defineAsyncComponent, h, onScopeDispose, type Component } from 'vue';
import { loadIcons } from '../look/icon-paths';
import { watchUse } from './button-in-use';
import { untilLoaded } from './retry';
import { loadInSpareTime } from './spare-time';
import { useAskAgain } from './use-ask-again';
import { useLaterTexts } from './use-later-texts';
import WaitingField from './WaitingField.vue';

type Load<T> = () => Promise<{ default: T }>;

/** Afterwards the part shows in the same moment as what is around it. */
function readyToShow(part: Component): Promise<unknown> {
  return (part as { __asyncLoader: () => Promise<unknown> }).__asyncLoader();
}

/** Parts of a page that nobody needs for the first click. They appear together with the later texts and icons. */
export function useLaterParts(): {
  /** A button in its place meanwhile keeps what is beside it from moving, and stays while in use. */
  part: <T extends Component>(load: Load<T>, meanwhile?: Component) => T;
  /** For a part with others in it, which would otherwise appear one after the other. */
  partWith: <T extends Component>(load: Load<T>, others: () => readonly Component[]) => T;
  /** For a part that few people open. It only loads when somebody does. */
  rarePart: <T extends Component>(load: Load<T>) => T;
  /**
   * For a part that takes the focus into a field. What somebody types before that is kept, after
   * Escape only for a part that remembers it as well.
   */
  partWithField: <T extends Component>(load: Load<T>, options?: { keepsText: boolean }) => T;
  /** To be called once the page is of use without them. */
  loadAhead: () => void;
} {
  const askAgain = useAskAgain();
  const laterTexts = useLaterTexts();
  const loads: (() => Promise<unknown>)[] = [];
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

  function withMeanwhile<T extends Component>(loader: Load<T>, loadingComponent: Component): T {
    return defineAsyncComponent({
      loader,
      loadingComponent,
      delay: 0,
      // Otherwise the page would wait for it.
      suspensible: false,
    });
  }

  return {
    part: (load, meanwhile) => {
      loads.push(load);
      const loader = complete(load);
      if (meanwhile === undefined) return defineAsyncComponent(loader);
      const { listeners, untilLeft } = watchUse();
      return withMeanwhile(
        async () => {
          const loaded = await loader();
          await untilLeft();
          return loaded;
        },
        () => h(meanwhile, listeners),
      );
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
    rarePart: (load) => defineAsyncComponent(complete(load)),
    partWithField: (load, { keepsText } = { keepsText: false }) => {
      loads.push(load);
      return withMeanwhile(complete(load), () => h(WaitingField, { keepsText }));
    },
    loadAhead: () => {
      stop();
      stop = loadInSpareTime(loads);
    },
  };
}
