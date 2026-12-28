import type { TextFrame } from '@zukumi/engine';

/** Lays a field exactly over the place where the canvas draws the text. */
export function layOver({ style }: HTMLElement, frame: TextFrame): void {
  style.transform = `matrix(${frame.matrix.join(',')})`;
  style.width = `${String(frame.width)}px`;
  style.height = `${String(frame.height)}px`;
  style.paddingTop = `${String(frame.offsetTop)}px`;
  style.fontSize = `${String(frame.fontSize)}px`;
  style.lineHeight = `${String(frame.lineHeight)}px`;
  style.color = frame.color;
}
