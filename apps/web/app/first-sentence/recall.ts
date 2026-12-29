import type { Id } from '@zukumi/model';
import { nameBoard, nameFrom } from './board-name';
import type { CarriedField } from './carried';
import { forgetSentence, readSentence } from './kept-sentence';
import { SentenceField } from './sentence-field';

/** Goes on after a reload: with the text, or with the name if the board has the text already. */
export function recallSentence(person: Id, board: Id, ready: string): CarriedField | null {
  const sentence = readSentence(person);
  if (sentence?.board?.id !== board) return null;
  if (sentence.note === null) {
    const field = new SentenceField({ person, sentence });
    field.speak({ question: '', ready });
    return field;
  }
  const name = nameFrom(sentence.text);
  if (name !== '') void nameBoard(sentence.board, name);
  forgetSentence(person);
  return null;
}
