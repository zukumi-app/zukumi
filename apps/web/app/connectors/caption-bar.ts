import {
  captionFieldsOf,
  captionLookOf,
  captionsOf,
  mostCaptions,
  sizeWithShare,
  textOf,
  type ConnectorProps,
  type ObjectOf,
} from '@zukumi/model';
import { sharedValue } from '../selection/properties';
import { common, marksOf, shareIn } from '../selection/text-style';

type Connector = ObjectOf<'connector'>;

/** How the texts of the selected connectors look, `undefined` where they differ. */
export interface CaptionLook {
  readonly textDirection: ConnectorProps['textDirection'] | undefined;
  readonly fontSize: number | undefined;
}

/** `null` if nothing is written on any of them. */
export function captionLook(connectors: readonly Connector[]): CaptionLook | null {
  const written = connectors.filter((connector) => captionsOf(connector).length > 0);
  if (written.length === 0) return null;
  return {
    textDirection: sharedValue(written, 'textDirection'),
    fontSize: common(written.map(sizeOfLine)),
  };
}

/** The texts with a size of their own say nothing about the others. */
function sizeOfLine(connector: Connector): number | undefined {
  const { props } = connector;
  const following = captionsOf(connector).filter(({ fontSize }) => fontSize === undefined);
  if (following.length === 0) return props.fontSize;
  return shownSizeOf(
    connector,
    following.map(({ field }) => field),
  );
}

/** How large the words in some texts really are, `undefined` for several sizes. */
export function shownSizeOf(connector: Connector, fields: readonly string[]): number | undefined {
  const sizes = fields.flatMap((field) => {
    const { fontSize } = captionLookOf(connector.props, field);
    const text = textOf(connector, field);
    return text === undefined
      ? []
      : marksOf(text.content).map((marks) => sizeWithShare(fontSize, shareIn(marks)));
  });
  return common(sizes);
}

/** Whether a connector can take another text. */
export function hasRoomForCaption({ props }: Connector): boolean {
  // The first one is always there and does not count.
  return captionFieldsOf(props).length <= mostCaptions;
}
