/// <reference lib="esnext.typedarrays" />
import * as Y from 'yjs';
import type { OpenText, TextMerger, TextRefusal } from '../apply.ts';
import type { Base64 } from '../base.ts';
import { limits } from '../limits.ts';
import { plainText, type TextField } from '../rich-text.ts';
import {
  applyTextUpdate,
  fragmentName,
  isParagraph,
  openInto,
  paragraphName,
  readRichText,
  textFragment,
  withState,
} from './document.ts';
import { countedDoc } from './counted-doc.ts';
import { deletesUnseen } from './deleted-paragraphs.ts';
import { Effort } from './effort.ts';
import { isKnownAttribute, isKnownFormat } from './format.ts';
import { Siblings } from './siblings.ts';

export const yjsTextMerger: TextMerger = {
  begin(): ReturnType<TextMerger['begin']> {
    const effort = new Effort();
    return { open: (field) => new CheckedText(field, effort) };
  },
};

/** Copy of a field that takes updates nobody has checked yet. After a refusal it is thrown away. */
class CheckedText implements OpenText {
  readonly #field: TextField;
  readonly #effort: Effort;
  readonly #siblings: Siblings;
  readonly #updates: Uint8Array[] = [];
  #doc: Y.Doc | null = null;

  constructor(field: TextField, effort: Effort) {
    this.#field = field;
    this.#effort = effort;
    this.#siblings = new Siblings(effort);
  }

  add(update: Base64): TextRefusal | null {
    if (bytesIn(update) > limits.textUpdateBytes) return 'limit_reached';
    return this.#attempt(() => {
      const doc = this.#open();
      const bytes = Uint8Array.fromBase64(update);
      const { structs: all, ds: deleted } = Y.decodeUpdate(bytes);
      const structs = all.filter(isItemOrGap);
      const known = ({ id }: Y.Item | Y.GC): number => Y.getState(doc.store, id.client);
      const added = structs.filter((struct) => struct.id.clock + struct.length > known(struct));
      const sessions = new Set(added.map(({ id }) => id.client));
      if (sessions.size > 1) return 'invalid';
      // Yjs would pass over what it takes for known, and the person would never learn of the loss.
      const isPassedOver = (struct: Y.Item | Y.GC): boolean =>
        struct.id.clock < known(struct) && (sessions.size === 0 || sessions.has(struct.id.client));
      if (structs.some(isPassedOver)) return 'text_base_missing';
      this.#siblings.addNew(
        added.filter((struct) => struct instanceof Y.Item),
        doc,
      );
      if (deletesUnseen(textFragment(doc), deleted, this.#effort)) return 'text_base_missing';
      applyTextUpdate(doc, bytes);
      if (isIncomplete(doc)) return 'text_base_missing';
      const isLost = added.some((struct) => struct instanceof Y.Item && isSwallowed(struct, doc));
      return isLost ? 'text_base_missing' : null;
    });
  }

  finish(): ReturnType<OpenText['finish']> {
    let field = this.#field;
    const refusal = this.#attempt(() => {
      const doc = this.#open();
      addMissingParagraph(textFragment(doc));
      if (!hasOnlyKnownContent(doc)) return 'invalid';
      field = withState(field, doc);
      const text = plainText(field.content);
      if (!isStorable(text) || !this.#readsTheSame(field)) return 'invalid';
      const isTooLarge =
        text.length > limits.textCharacters || bytesIn(field.state) > limits.textStateBytes;
      return isTooLarge ? 'limit_reached' : null;
    });
    if (refusal !== null) return { ok: false, reason: refusal };
    // What Yjs has understood instead of the received bytes, so that nothing unchecked is passed on.
    return { ok: true, field, update: Y.mergeUpdates(this.#updates).toBase64() };
  }

  #open(): Y.Doc {
    if (this.#doc !== null) return this.#doc;
    const doc = countedDoc(this.#effort);
    openInto(doc, this.#field);
    this.#siblings.addAll(doc);
    doc.on('update', (update: Uint8Array) => {
      this.#updates.push(update);
    });
    this.#doc = doc;
    return doc;
  }

  /**
   * Damaged bytes may lead to a state that Yjs writes but cannot read, or reads with characters in
   * another order. Then people would see different texts for good.
   */
  #readsTheSame(field: TextField): boolean {
    this.#siblings.payAgain();
    const reopened = countedDoc(this.#effort);
    openInto(reopened, field);
    return JSON.stringify(readRichText(reopened)) === JSON.stringify(field.content);
  }

  /** Damaged bytes make Yjs throw, and so does too much work. */
  #attempt(act: () => TextRefusal | null): TextRefusal | null {
    try {
      return act();
    } catch {
      return this.#effort.isExceeded ? 'limit_reached' : 'invalid';
    }
  }
}

/** Gaps stand for characters that were deleted together with the paragraph around them. */
function isItemOrGap(struct: unknown): struct is Y.Item | Y.GC {
  return struct instanceof Y.Item || struct instanceof Y.GC;
}

/** Yjs drops characters without a word if their neighbour or the paragraph around them is gone. */
function isSwallowed({ id }: Y.Item, { store }: Y.Doc): boolean {
  return Y.getItem(store, id) instanceof Y.GC;
}

/** Told from the length, so that nothing too large is decoded. */
function bytesIn(base64: Base64): number {
  const filling = base64.endsWith('==') ? 2 : Number(base64.endsWith('='));
  return (base64.length * 3) / 4 - filling;
}

function isIncomplete({ store }: Y.Doc): boolean {
  return store.pendingStructs !== null || store.pendingDs !== null;
}

/** Two people may each have deleted the paragraph the other one kept. */
function addMissingParagraph(fragment: Y.XmlFragment): void {
  if (fragment.length === 0) fragment.insert(0, [new Y.XmlElement(paragraphName)]);
}

/** Looks at every item, including those that are not visible in the text. */
function hasOnlyKnownContent(doc: Y.Doc): boolean {
  const hasOneRoot = [...doc.share.keys()].every((name) => name === fragmentName);
  return hasOneRoot && [...doc.store.clients.values()].flat().every(isKnownStruct);
}

function isKnownStruct(struct: Y.Item | Y.GC): boolean {
  if (struct instanceof Y.GC) return true;
  const { content, parent, parentSub } = struct;
  if (parentSub !== null) return isParagraph(parent) && isKnownAttribute(parentSub, struct);
  return (
    content instanceof Y.ContentString ||
    content instanceof Y.ContentDeleted ||
    (content instanceof Y.ContentFormat && isKnownFormat(content)) ||
    (content instanceof Y.ContentType &&
      (content.type instanceof Y.XmlText || isParagraph(content.type)))
  );
}

/** PostgreSQL stores neither the null character nor half a surrogate pair. */
function isStorable(text: string): boolean {
  return !text.includes('\0') && text.isWellFormed();
}
