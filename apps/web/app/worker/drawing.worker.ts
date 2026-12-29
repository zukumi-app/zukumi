import { drawingHandlers } from '../exporting/draw-job';
import { addFonts } from '../exporting/font-files';
import { serve } from './serve';

const fonts: unknown = Reflect.get(self, 'fonts');
// The page takes over if this fails before the worker is ready.
if (!(fonts instanceof FontFaceSet)) throw new Error('This browser keeps fonts from workers');

serve(
  self,
  drawingHandlers({
    document: { createElement: () => new OffscreenCanvas(1, 1) },
    addFonts: (files) => addFonts(fonts, files),
  }),
);
