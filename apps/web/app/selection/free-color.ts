import { toFreeColor, type FreeColor } from '@zukumi/model';
import { readonly, shallowRef, type Ref } from 'vue';

/** Named colours follow the light or dark scheme. A free one stays as it is, whatever it is used for. */
export function cssColor(token: string): string {
  const start = token.indexOf('#');
  return start === -1 ? `var(--zk-color-${token})` : token.slice(start);
}

/** Its code as the page shows it now, `null` for something that is no plain colour. */
export function codeOf(token: string): FreeColor | null {
  const start = token.indexOf('#');
  if (start !== -1) return toFreeColor(token.slice(start));
  const styles = getComputedStyle(document.documentElement);
  return toFreeColor(styles.getPropertyValue(`--zk-color-${token}`));
}

/** Together with the button for another one, they fill a row. */
const mostOwn = 8;
const own = shallowRef<readonly FreeColor[]>([]);

/** Colours somebody has mixed, the newest first. Reloading the page forgets them. */
export const ownColors: Readonly<Ref<readonly FreeColor[]>> = readonly(own);

/**
 * Keeps a colour, in the place of one that was only a step on the way to it. Says whether it is new,
 * because a known one must not go with the next step.
 */
export function rememberColor(color: FreeColor, step: FreeColor | null = null): boolean {
  const others = own.value.filter((other) => other !== step);
  const isNew = !others.includes(color);
  own.value = isNew ? [color, ...others].slice(0, mostOwn) : others;
  return isNew;
}

/** Objects that have it keep it. */
export function forgetColor(color: FreeColor): void {
  own.value = own.value.filter((other) => other !== color);
}
