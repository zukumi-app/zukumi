import type { Rect } from '@zukumi/model';

/**
 * The part of the canvas beside a panel, on whichever side it stands. On a narrow page the panel lies
 * over the lower part and leaves the width as it is.
 */
export function areaBeside(
  canvas: { readonly width: number; readonly height: number },
  panel: Rect | null,
): Rect {
  const whole = { x: 0, y: 0, width: canvas.width, height: canvas.height };
  if (panel === null || panel.width === 0 || panel.width > canvas.width / 2) return whole;
  const end = panel.x + panel.width;
  const isOnTheRight = panel.x + panel.width / 2 > canvas.width / 2;
  return isOnTheRight
    ? { ...whole, width: panel.x }
    : { ...whole, x: end, width: canvas.width - end };
}
