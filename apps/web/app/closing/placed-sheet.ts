import type { BoardObject, DocumentView, Id } from '@zukumi/model';

/** Edge to the frame on every side. */
export const margin = 40;
/** Room for the pieces of a sheet from side to side. */
export const inner = 800;
export const plain = {
  fill: 'white',
  stroke: 'none',
  align: 'start',
  verticalAlign: 'top',
} as const;
/** How the topic of every sheet looks, and nothing that people draw by themselves. */
export const topicLook = { ...plain, fontSize: 28, width: inner } as const;

/** Frames that hold a sheet of results. Known by its topic, because titles can be changed. */
export function placedSheetsOn(view: DocumentView): ReadonlySet<Id> {
  const frames = [...view.ids()].flatMap((id) => {
    const object = view.get(id);
    return object !== undefined && isTopic(object) ? [object.props.parent] : [];
  });
  return new Set(frames.filter((frame) => frame !== null));
}

function isTopic(object: BoardObject): boolean {
  if (object.kind !== 'shape' || object.props.x !== margin) return false;
  const { fill, stroke, align, verticalAlign, fontSize, width } = object.props;
  return (
    fill === topicLook.fill &&
    stroke === topicLook.stroke &&
    align === topicLook.align &&
    verticalAlign === topicLook.verticalAlign &&
    fontSize === topicLook.fontSize &&
    width === topicLook.width
  );
}
