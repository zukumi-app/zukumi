import type { Point } from '@zukumi/model';
import { gridOf } from './grid.ts';
import { gridFragmentShader, gridVertexShader } from './grid-shaders.ts';
import { INSTANCE_BYTES, instanceFields, type Run } from './instances.ts';
import { markerShine } from './marker-look.ts';
import type { CardCanvas, GraphicsCard, WatchedCanvas } from './webgl-card.ts';
import type { Palette, Rgba } from './palette.ts';
import { paperLook } from './paper-look.ts';
import { boardFragmentShader } from './shaders.ts';
import { boardVertexShader } from './vertex-shader.ts';
import type { Paper, Pass, PictureSource, Surface } from './surface.ts';
import { PAGE_SIDE, type PixelView } from './text-atlas.ts';

/** Finds the place of a uniform. */
type Uniforms = (name: string) => WebGLUniformLocation | null;

interface Rectangles {
  readonly buffer: WebGLBuffer;
  readonly fields: WebGLVertexArrayObject;
  bytes: number;
  runs: readonly Run[];
}

/** One large triangle, for what fills the whole picture. */
interface Covering {
  readonly buffer: WebGLBuffer;
  readonly fields: WebGLVertexArrayObject;
}

/** Place of the picture among the textures. */
const PICTURE_UNIT = 1;

/** Corners of a triangle that covers the whole picture. */
const COVERING = new Float32Array([-1, -1, 3, -1, -1, 3]);

/** Null if the browser has no graphics card to offer. Tells if the card refuses without a reason. */
export function createSurface(
  canvas: CardCanvas,
  pages: number,
  onUnexplained: () => void,
): Surface | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  return gl === null ? null : new WebGlSurface(gl, pages, onUnexplained);
}

/** Tells when the graphics card has forgotten a canvas, and when it can be used again. */
export function watchCanvas(
  canvas: WatchedCanvas,
  { onLost, onRestored }: { onLost: () => void; onRestored: () => void },
): void {
  canvas.addEventListener('webglcontextlost', (event) => {
    // Only then the browser offers a new context.
    event.preventDefault();
    onLost();
  });
  canvas.addEventListener('webglcontextrestored', onRestored);
}

class WebGlSurface implements Surface {
  readonly #gl: GraphicsCard;
  readonly #board: Program;
  readonly #grid: Program;
  readonly #covering: Covering;
  readonly #text: WebGLTexture;
  readonly #rectangles = new Map<string, Rectangles>();
  readonly #pictures = new Map<string, WebGLTexture>();
  /** Bound while there is no picture, because the shader always wants one. */
  readonly #noPicture: WebGLTexture;

  constructor(gl: GraphicsCard, pages: number, onUnexplained: () => void) {
    this.#gl = gl;
    this.#board = createProgram(gl, [boardVertexShader, boardFragmentShader], onUnexplained);
    this.#grid = createProgram(gl, [gridVertexShader, gridFragmentShader], onUnexplained);
    this.#covering = createCovering(gl);
    this.#text = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#text);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, PAGE_SIDE, PAGE_SIDE, pages);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    clearPages(gl, this.#text, pages);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.#noPicture = gl.createTexture();
    this.#bindPicture(this.#noPicture, () => {
      const pixel = new Uint8Array(4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    });
    // Only for canvases and images from here on. Browsers warn about it for plain bytes.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  resize(width: number, height: number): void {
    this.#gl.canvas.width = width;
    this.#gl.canvas.height = height;
    this.#gl.viewport(0, 0, width, height);
  }

  setRectangles(key: string, data: Uint32Array<ArrayBuffer>, runs: readonly Run[]): void {
    const gl = this.#gl;
    const rectangles = this.#rectangles.get(key) ?? this.#create(key);
    gl.bindBuffer(gl.ARRAY_BUFFER, rectangles.buffer);
    if (data.byteLength > rectangles.bytes) {
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      rectangles.bytes = data.byteLength;
    } else {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    }
    rectangles.runs = runs.map((run) => ({ ...run }));
  }

  dropRectangles(key: string): void {
    const rectangles = this.#rectangles.get(key);
    if (rectangles === undefined) return;
    this.#gl.deleteBuffer(rectangles.buffer);
    this.#gl.deleteVertexArray(rectangles.fields);
    this.#rectangles.delete(key);
  }

  putText(
    page: number,
    spot: Point,
    source: PictureSource,
    { width, height }: { width: number; height: number },
  ): void {
    const gl = this.#gl;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#text);
    gl.texSubImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      spot.x,
      spot.y,
      page,
      width,
      height,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source,
    );
  }

  putPicture(key: string, source: PictureSource): void {
    const gl = this.#gl;
    this.dropPicture(key);
    const picture = gl.createTexture();
    this.#pictures.set(key, picture);
    this.#bindPicture(picture, () => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
  }

  dropPicture(key: string): void {
    this.#gl.deleteTexture(this.#pictures.get(key) ?? null);
    this.#pictures.delete(key);
  }

  draw(view: PixelView, palette: Palette, passes: readonly Pass[], paper: Paper): void {
    this.#drawGrid(view, palette);
    this.#drawBoard(view, palette, passes, paper);
  }

  destroy(): void {
    // Frees memory at once instead of whenever the canvas is collected. Losing the context on purpose
    // would do so as well, but looks like a failure to the browser and to whoever watches the canvas.
    const gl = this.#gl;
    for (const key of [...this.#rectangles.keys()]) this.dropRectangles(key);
    for (const key of [...this.#pictures.keys()]) this.dropPicture(key);
    gl.deleteTexture(this.#text);
    gl.deleteTexture(this.#noPicture);
    gl.deleteVertexArray(this.#covering.fields);
    gl.deleteBuffer(this.#covering.buffer);
    this.#board.destroy();
    this.#grid.destroy();
    this.resize(1, 1);
  }

  #drawGrid(view: PixelView, palette: Palette): void {
    const gl = this.#gl;
    const { spacing, finerDots, offset } = gridOf(view);
    const grid = this.#grid.use();
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.#covering.fields);
    gl.uniform1f(grid('u_height'), view.height);
    gl.uniform2f(grid('u_offset'), offset.x, offset.y);
    gl.uniform1f(grid('u_spacing'), spacing);
    gl.uniform1f(grid('u_pixelRatio'), view.pixelRatio);
    gl.uniform1f(grid('u_finerDots'), finerDots);
    gl.uniform4fv(grid('u_dot'), palette.gridDot);
    gl.uniform4fv(grid('u_ground'), palette.ground);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #drawBoard(view: PixelView, palette: Palette, passes: readonly Pass[], paper: Paper): void {
    const gl = this.#gl;
    const board = this.#board.use();
    gl.enable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#text);
    gl.uniform2f(board('u_canvas'), view.width, view.height);
    gl.uniform1f(board('u_scale'), view.scale);
    gl.uniform1f(board('u_pixelRatio'), view.pixelRatio);
    gl.uniform4fv(board('u_shadowNear'), premultiplied(palette.shadowNear));
    gl.uniform4fv(board('u_shadowFar'), premultiplied(palette.shadowFar));
    gl.uniform4fv(board('u_paperEdge'), premultiplied(palette.paperEdge));
    gl.uniform1i(board('u_picture'), PICTURE_UNIT);
    gl.uniform1f(board('u_raised'), paper === 'raised' ? 1 : 0);
    const { darkest, lightest, bend, rise, ...shadow } = paperLook;
    gl.uniform3f(board('u_paperLight'), darkest, lightest, bend);
    gl.uniform3f(
      board('u_paperShadow'),
      shadow.shadowReach,
      shadow.shadowSoftness,
      shadow.shadowStrength,
    );
    gl.uniform1f(board('u_paperRise'), rise);
    const shine = markerShine[palette.theme];
    gl.uniform1f(board('u_shine'), shine);
    // Only markers that shine have to know what lies below them.
    const lastMarked =
      shine === 0
        ? -1
        : passes.findLastIndex(({ key }) =>
            (this.#rectangles.get(key)?.runs ?? []).some(({ look }) => look === 'marker'),
          );
    if (lastMarked !== -1) {
      gl.clearDepth(0);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    passes.forEach(({ key, offset, lift }, index) => {
      const rectangles = this.#rectangles.get(key);
      if (rectangles === undefined) return;
      gl.uniform2f(board('u_offset'), offset.x, offset.y);
      gl.uniform1f(board('u_lift'), lift);
      gl.bindVertexArray(rectangles.fields);
      gl.bindBuffer(gl.ARRAY_BUFFER, rectangles.buffer);
      this.#drawRuns(rectangles.runs, index <= lastMarked, board);
    });
    gl.bindVertexArray(null);
  }

  #drawRuns(runs: readonly Run[], knowsGround: boolean, board: Uniforms): void {
    const gl = this.#gl;
    let first = 0;
    // Everything before is known as ground.
    let known = 0;
    for (const { look, count } of runs) {
      if (count === 0) continue;
      if (look === 'marker' && knowsGround) {
        this.#drawGround(known, first, board);
        known = first + count;
      }
      this.#pointFieldsTo(first);
      first += count;
      if (look === 'marker') {
        this.#drawMarkers(count, knowsGround, board);
        continue;
      }
      if (look !== 'plain') {
        const picture = this.#pictures.get(look.picture);
        this.#bindPicture(picture ?? this.#noPicture);
        gl.uniform1i(board('u_hasPicture'), picture === undefined ? 0 : 1);
      }
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    if (knowsGround) this.#drawGround(known, first, board);
  }

  /** Changes nothing that can be seen. The depth remembers for each pixel whether it is bright. */
  #drawGround(from: number, to: number, board: Uniforms): void {
    if (from === to) return;
    const gl = this.#gl;
    this.#pointFieldsTo(from);
    gl.colorMask(false, false, false, false);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.uniform1i(board('u_part'), 3);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, to - from);
    gl.uniform1i(board('u_part'), 0);
    gl.disable(gl.DEPTH_TEST);
    gl.colorMask(true, true, true, true);
  }

  /** Only what is done meanwhile concerns the picture. Everything else is meant for the texts. */
  #bindPicture(picture: WebGLTexture, meanwhile?: () => void): void {
    const gl = this.#gl;
    gl.activeTexture(gl.TEXTURE0 + PICTURE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    meanwhile?.();
    gl.activeTexture(gl.TEXTURE0);
  }

  /**
   * Keeps the darker value of each channel, so dark letters stay as they are and nothing is marked
   * twice. Dark ground keeps the lighter one instead, so light letters stay as they are there.
   */
  #drawMarkers(count: number, knowsGround: boolean, board: Uniforms): void {
    const gl = this.#gl;
    const draw = (part: number): void => {
      gl.uniform1i(board('u_part'), part);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    };
    gl.blendEquation(gl.MIN);
    if (knowsGround) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.depthFunc(gl.LEQUAL);
      draw(1);
      gl.blendEquation(gl.MAX);
      gl.depthFunc(gl.GEQUAL);
      draw(2);
      gl.depthMask(true);
      gl.disable(gl.DEPTH_TEST);
    } else draw(1);
    gl.blendEquation(gl.FUNC_ADD);
    gl.uniform1i(board('u_part'), 0);
  }

  #create(key: string): Rectangles {
    const gl = this.#gl;
    const buffer = gl.createBuffer();
    const fields = gl.createVertexArray();
    gl.bindVertexArray(fields);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const location of instanceFields.keys()) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribDivisor(location, 1);
    }
    gl.bindVertexArray(null);
    const rectangles = { buffer, fields, bytes: 0, runs: [] };
    this.#rectangles.set(key, rectangles);
    return rectangles;
  }

  /** The fields of the bound buffer begin with this rectangle. */
  #pointFieldsTo(first: number): void {
    const gl = this.#gl;
    let offset = first * INSTANCE_BYTES;
    instanceFields.forEach(({ size, type }, location) => {
      const isColor = type === 'color';
      gl.vertexAttribPointer(
        location,
        size,
        isColor ? gl.UNSIGNED_BYTE : gl.FLOAT,
        isColor,
        INSTANCE_BYTES,
        offset,
      );
      offset += isColor ? size : size * 4;
    });
  }
}

/** Without an attribute of their own, some browsers have to imitate one for the corners. */
function createCovering(gl: GraphicsCard): Covering {
  const [buffer, fields] = [gl.createBuffer(), gl.createVertexArray()];
  gl.bindVertexArray(fields);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, COVERING, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { buffer, fields };
}

/** The card does this at once. Otherwise the browser fills all pages while the first picture waits. */
function clearPages(gl: GraphicsCard, texture: WebGLTexture, pages: number): void {
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  for (let page = 0; page < pages; page += 1) {
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture, 0, page);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(target);
}

function premultiplied([red, green, blue, alpha]: Rgba): Rgba {
  return [red * alpha, green * alpha, blue * alpha, alpha];
}

/** A pair of shaders on the graphics card. */
interface Program {
  readonly destroy: () => void;
  /** Selects the program. The result finds the place of a uniform. */
  readonly use: () => Uniforms;
}

function createProgram(
  gl: GraphicsCard,
  [vertexSource, fragmentSource]: readonly [string, string],
  onUnexplained: () => void,
): Program {
  const program = gl.createProgram();
  const locations = new Map<string, WebGLUniformLocation | null>();
  attachShader(gl, program, gl.VERTEX_SHADER, vertexSource);
  attachShader(gl, program, gl.FRAGMENT_SHADER, fragmentSource);
  gl.linkProgram(program);
  const isLinked = gl.getProgramParameter(program, gl.LINK_STATUS) === true;
  if (!isLinked && !gl.isContextLost()) {
    const reason = gl.getProgramInfoLog(program) ?? '';
    if (reason !== '') throw new Error(`The shaders do not fit together: ${reason}`);
    // A lost card gives no reason, and the browser may tell about the loss only after this.
    onUnexplained();
  }
  const locationOf = (name: string): WebGLUniformLocation | null => {
    const known = locations.get(name);
    if (known !== undefined) return known;
    const location = gl.getUniformLocation(program, name);
    locations.set(name, location);
    return location;
  };
  return {
    destroy: () => {
      gl.deleteProgram(program);
    },
    use: () => {
      gl.useProgram(program);
      return locationOf;
    },
  };
}

function attachShader(gl: GraphicsCard, program: WebGLProgram, type: number, source: string): void {
  const shader = gl.createShader(type);
  // Without a shader the context is lost, which is handled where the context is watched.
  if (shader === null) return;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  gl.attachShader(program, shader);
  gl.deleteShader(shader);
}
