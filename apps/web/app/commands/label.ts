import type { CommandContext } from './command';
import type { CommandName } from '.';
import type { TextKey } from '../composables/useText';

/** One command locks and unlocks, another protects and releases. Their names say what comes next. */
export function labelKeyOf(name: CommandName, { offered, showsPointers }: CommandContext): TextKey {
  if (name === 'lock') return offered.has('unlock') ? 'selection.unlock' : 'selection.lock';
  if (name === 'protect') {
    return offered.has('unprotect') ? 'selection.unprotect' : 'selection.protect';
  }
  if (name === 'assign_me') return offered.has('release_me') ? 'assign.releaseMe' : 'assign.me';
  if (name === 'hide_from_others') {
    return offered.has('show_to_others') ? 'selection.show' : 'selection.hide';
  }
  return name === 'pointers' ? pointersKey(showsPointers) : `commands.${name}`;
}

function pointersKey(areShown: boolean): TextKey {
  return areShown ? 'board.pointers.hide' : 'board.pointers.show';
}
