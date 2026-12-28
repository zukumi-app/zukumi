/** What the engine draws with on a flat canvas. */
export type Pencil = Pick<
  CanvasRenderingContext2D,
  | 'beginPath'
  | 'clearRect'
  | 'clip'
  | 'createImageData'
  | 'createLinearGradient'
  | 'direction'
  | 'drawImage'
  | 'fill'
  | 'fillRect'
  | 'fillStyle'
  | 'fillText'
  | 'font'
  | 'fontKerning'
  | 'globalAlpha'
  | 'globalCompositeOperation'
  | 'imageSmoothingQuality'
  | 'lineCap'
  | 'lineDashOffset'
  | 'lineJoin'
  | 'lineWidth'
  | 'putImageData'
  | 'rect'
  | 'restore'
  | 'rotate'
  | 'save'
  | 'scale'
  | 'setLineDash'
  | 'setTransform'
  | 'stroke'
  | 'strokeStyle'
  | 'textBaseline'
  | 'textRendering'
  | 'transform'
  | 'translate'
> & {
  readonly getTransform: () => Pick<DOMMatrix, 'a' | 'e' | 'f'>;
  readonly measureText: (text: string) => GlyphBounds;
};

type GlyphBounds = Pick<
  TextMetrics,
  | 'actualBoundingBoxAscent'
  | 'actualBoundingBoxDescent'
  | 'actualBoundingBoxLeft'
  | 'actualBoundingBoxRight'
  | 'width'
>;

/** A canvas as far as the engine draws on it. */
export interface FlatCanvas {
  width: number;
  height: number;
  readonly getContext: (kind: '2d', settings?: CanvasRenderingContext2DSettings) => Pencil | null;
}

/** Whatever creates canvases, usually the document. */
export interface CanvasMaker {
  readonly createElement: (name: 'canvas') => HTMLCanvasElement;
}
