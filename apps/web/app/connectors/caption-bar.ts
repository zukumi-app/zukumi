import {
  captionFieldsOf,
  captionsOf,
  mostCaptions,
  type ConnectorProps,
  type ObjectOf,
} from '@zukumi/model';
import { sharedValue } from '../selection/properties';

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
    fontSize: sharedValue(written, 'fontSize'),
  };
}

/** Whether a connector can take another text. */
export function hasRoomForCaption({ props }: Connector): boolean {
  // The first one is always there and does not count.
  return captionFieldsOf(props).length <= mostCaptions;
}
