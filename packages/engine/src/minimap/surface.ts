import type { MapCanvas, MapSurface } from './minimap.ts';

/** The map on a canvas of the page, with a sheet of the same kind that nobody sees. */
export function surfaceOf(canvas: HTMLCanvasElement & MapCanvas): MapSurface {
  const sheet = canvas.ownerDocument.createElement('canvas');
  return {
    canvas,
    sheet: {
      canvas: sheet,
      pencil: sheet.getContext('2d'),
      show: () => {
        canvas.getContext('2d')?.drawImage(sheet, 0, 0);
      },
    },
  };
}
