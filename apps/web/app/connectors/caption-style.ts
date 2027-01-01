import {
  captionLookOf,
  placeOfCaption,
  textOf,
  withCaptionLook,
  type CaptionPlace,
  type ObjectOf,
} from '@zukumi/model';
import type { CaptionChange } from '../selection/properties';
import { nextListedSize } from '../selection/text-sizes';
import {
  attributesOf,
  switches,
  type WordLook,
  type WordLookChange,
} from '../selection/text-style';
import {
  lookOfWords,
  withFollowingTexts,
  withMarks,
  type Styled,
  type WithLook,
} from '../selection/whole-style';

type Connector = ObjectOf<'connector'>;

/** What the bar changes about a single text on a line. */
export type OneCaptionChange =
  | WordLookChange
  | { readonly type: 'direction'; readonly textDirection: Connector['props']['textDirection'] }
  /** `null` for the size of the line. */
  | { readonly type: 'size'; readonly fontSize: number | null }
  /** Words of several sizes go up or down together. */
  | { readonly type: 'step'; readonly by: 1 | -1 }
  /** Looks like the line again. */
  | { readonly type: 'follow' };

function onlyText(connector: Connector, field: string): Connector {
  const text = textOf(connector, field);
  return { ...connector, texts: text === undefined ? {} : { [field]: text } };
}

/** How the words of a single text look. */
export function lookOfCaption(connector: Connector, field: string): WordLook {
  return lookOfWords(onlyText(connector, field));
}

/** Whether a text has anything of its own that it can give up. */
export function hasOwnValues({ props }: Connector, field: string): boolean {
  const { textDirection, fontSize, ownLook } = placeOfCaption(props, field) ?? {};
  return [textDirection, fontSize, ownLook].some((value) => value !== undefined);
}

interface Plan {
  readonly own: Parameters<typeof withCaptionLook>[2];
  readonly marks: Readonly<Record<string, unknown>>;
}

function planFor(connector: Connector, field: string, change: OneCaptionChange): Plan {
  switch (change.type) {
    case 'direction':
      return { own: { textDirection: change.textDirection }, marks: {} };
    case 'size':
      return { own: { fontSize: change.fontSize }, marks: { size: null } };
    case 'step': {
      const { fontSize } = captionLookOf(connector.props, field);
      return { own: { fontSize: nextListedSize(fontSize, change.by, 96) ?? fontSize }, marks: {} };
    }
    case 'follow':
      return {
        own: { textDirection: null, fontSize: null, ownLook: null },
        marks: { ...sharedMarks(connector, field), size: null },
      };
    case 'switch':
    case 'color':
      return { own: { ownLook: true }, marks: attributesOf(change) };
  }
}

/** What the texts without a look of their own have in common. The line itself keeps no such look. */
function sharedMarks(connector: Connector, except: string): Record<string, unknown> {
  const others = Object.entries(withFollowingTexts(connector).texts).filter(
    ([field]) => field !== except,
  );
  const look = lookOfWords({ ...connector, texts: Object.fromEntries(others) });
  return {
    color: look.color ?? null,
    ...Object.fromEntries(
      switches.map((name) => [name, look.switches[name] === true ? true : null]),
    ),
  };
}

/** Changes one text on a line and leaves the others alone. */
export function withCaptionChanged(
  connector: Connector,
  field: string,
  change: OneCaptionChange,
  withLook: WithLook,
): Styled {
  const { own, marks } = planFor(connector, field, change);
  const words = withMarks(onlyText(connector, field), marks, withLook);
  return withProps(connector, withCaptionLook(connector.props, field, own), words);
}

/** Changes all texts that follow the line. A new size counts for each of their words. */
export function withCaptionsChanged(
  connector: Connector,
  change: CaptionChange,
  withLook: WithLook,
): Styled {
  const { fontSize } = change;
  const texts = Object.entries(connector.texts).filter(
    ([field]) => placeOfCaption(connector.props, field)?.fontSize === undefined,
  );
  const following = { ...connector, texts: Object.fromEntries(texts) };
  const words = withMarks(following, fontSize === undefined ? {} : { size: null }, withLook);
  const { textDirection = connector.props.textDirection } = change;
  return withProps(
    connector,
    {
      ...(textDirection !== connector.props.textDirection && { textDirection }),
      ...(fontSize !== undefined && fontSize !== connector.props.fontSize && { fontSize }),
    },
    words,
  );
}

type Props = CaptionChange | Readonly<Record<string, CaptionPlace>>;

function withProps({ id }: Connector, props: Props, words: Styled): Styled {
  if (Object.keys(props).length === 0) return words;
  return { ...words, operations: [{ op: 'set', object: id, props }, ...words.operations] };
}
