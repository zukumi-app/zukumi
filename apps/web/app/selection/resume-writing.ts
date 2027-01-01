import type { InjectionKey } from 'vue';

/** After a choice with the pointer the next character belongs to the selected object again. */
export const resumeWriting: InjectionKey<() => void> = Symbol('resume writing');

/** In a bar beside an open field. The field keeps what is marked and has the caret again afterwards. */
export const besideField: InjectionKey<boolean> = Symbol('beside field');
