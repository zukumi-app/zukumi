import { emptyTextField, type Id, type RichText, type TextField } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';

/** A field an editor can open, from content that comes without its history. */
export function textFieldFrom(content: RichText, note: Id): TextField {
  const empty = emptyTextField(note);
  return { ...empty, content, tail: [textUpdateFrom(content, empty)] };
}
