/** The drawing of a person is 54 high, with the middle of the figure at 24. */
export const figureDrawing = { width: 40, height: 54, middle: 24 };

/** As wide as the drawing is at this height. */
export function figureWidth(height: number): number {
  return (figureDrawing.width * height) / figureDrawing.height;
}
