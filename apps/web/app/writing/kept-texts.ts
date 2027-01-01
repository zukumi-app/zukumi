import { textOf, type OwnText } from '@zukumi/model';
import type { StoredText } from '../connection/queue-storage';
import { isEmpty, type CurrentWriting } from './current-writing';
import type { WritingPlace } from './writing-document';
import type { WrittenSession } from './writing-contract';

type Opened = Pick<CurrentWriting, 'document' | 'keptBefore'>;

/** Own texts of this field that the board has not taken. */
export function keptTextsOf(
  session: WrittenSession,
  { object, field }: WritingPlace,
): readonly StoredText[] {
  return session.state.keptTexts.filter((kept) => kept.object === object && kept.field === field);
}

/**
 * Those that have come since the field was opened. A refusal because of a replaced text says nothing
 * about the one that has taken its place.
 */
export function newlyKept(
  session: WrittenSession,
  { document, keptBefore }: Opened,
): readonly StoredText[] {
  const { place, generation } = document;
  const target = session.view.get(place.object);
  const isCurrent = target !== undefined && textOf(target, place.field)?.generation === generation;
  return keptTextsOf(session, place).filter(
    ({ id, cause }) => !keptBefore.has(id) && !(isCurrent && cause === 'text_replaced'),
  );
}

/** What has been refused in this field since it was opened is part of the text by now. */
export function keepText(
  session: WrittenSession,
  opened: Opened,
  text: OwnText,
  cause: StoredText['cause'],
): void {
  if (isEmpty(text)) return;
  const refused = newlyKept(session, opened).filter(({ basis }) => basis === text.basis);
  session.keepText(text, cause);
  for (const { id } of refused) session.forgetText(id);
}
