import {
  emptyTextField,
  limits,
  plainText,
  type Id,
  type RichText,
  type TextField,
} from '@zukumi/model';
import { runsOf, textUpdateFrom, yjsTextMerger } from '@zukumi/model/text';

export type FreshText =
  | { readonly ok: true; readonly field: TextField }
  | { readonly ok: false; readonly reason: 'invalid' | 'limit_reached' };

/**
 * Changes of the look within a text. The checks of the finished text have never let more than about
 * 2,350 pass, so this refuses nothing they would accept.
 */
const mostRuns = 2_500;

/** Characters the database cannot store. */
const unstorable = /[\0\p{Cs}]/u;

/**
 * A text field with what somebody has just sent and nothing else in its editing state. It passes the
 * same checks as text that is written openly. Its size decides how much work building it is, so that
 * comes first.
 */
export function sentText(object: Id, content: RichText): FreshText {
  const characters = plainText(content);
  if (characters.length > limits.textCharacters || runsOf(content).length > mostRuns) {
    return { ok: false, reason: 'limit_reached' };
  }
  if (unstorable.test(characters)) return { ok: false, reason: 'invalid' };
  const empty = emptyTextField(object);
  const text = yjsTextMerger.begin().open(empty);
  const refusal = text.add(textUpdateFrom(content, empty));
  const merged = refusal === null ? text.finish() : { ok: false as const, reason: refusal };
  if (merged.ok) return { ok: true, field: merged.field };
  return { ok: false, reason: merged.reason === 'limit_reached' ? 'limit_reached' : 'invalid' };
}
