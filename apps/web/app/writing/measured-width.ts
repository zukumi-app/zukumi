import type { WritingSession } from '@zukumi/engine';
import type { Id } from '@zukumi/model';
import type { WrittenSession } from './writing-contract';

/**
 * Free text grows with its content, so everyone needs the width measured here. It follows from the
 * text, therefore it is no step of its own for undo.
 */
export function saveMeasuredWidth(session: WrittenSession, id: Id, writing: WritingSession): void {
  const object = session.view.get(id);
  const isGrowing =
    object?.kind === 'mindmap_node' || (object?.kind === 'text' && object.props.sizing === 'auto');
  if (!isGrowing) return;
  const width = writing.frame.measuredWidth;
  if (width === object.props.width) return;
  session.applyText([{ op: 'set', object: id, props: { width } }], []);
}
