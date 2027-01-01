import type { ParagraphAttrs } from '@zukumi/model';
import { InputRule, inputRules } from 'prosemirror-inputrules';
import type { Plugin } from 'prosemirror-state';
import { isInList, setList } from './text-commands';

const signs: readonly (readonly [RegExp, ParagraphAttrs])[] = [
  [/^[-*]\s$/, { list: 'bullet', level: 0 }],
  [/^1[.)]\s$/, { list: 'number', level: 0 }],
  [/^\[ ?\]\s$/, { list: 'check', level: 0, checked: false }],
  [/^\[x\]\s$/i, { list: 'check', level: 0, checked: true }],
];

/** A sign and a space at the beginning of a line make it a list. Backspace gives them back. */
export function listRules(isOffered: () => boolean, beforeList: () => void): Plugin {
  const rules = signs.map(
    ([sign, list]) =>
      new InputRule(sign, (state, _match, start, end) => {
        if (!isOffered() || isInList(state)) return null;
        beforeList();
        const tr = state.tr.delete(start, end);
        setList(tr, state.doc.resolve(start).before(), list);
        return tr;
      }),
  );
  return inputRules({ rules });
}
