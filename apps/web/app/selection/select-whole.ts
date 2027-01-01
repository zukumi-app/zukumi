/** Whoever clicks into a short value means another one, not more characters. A part marked by hand stays. */
export function selectWhole({ target }: Event): void {
  if (!(target instanceof HTMLInputElement) || target.type !== 'text') return;
  if (target.selectionStart === target.selectionEnd) target.select();
}
