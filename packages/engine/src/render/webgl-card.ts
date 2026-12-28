type CreatingName =
  | 'createBuffer'
  | 'createFramebuffer'
  | 'createProgram'
  | 'createShader'
  | 'createTexture'
  | 'createVertexArray';
type DeletingName =
  | 'deleteBuffer'
  | 'deleteFramebuffer'
  | 'deleteProgram'
  | 'deleteShader'
  | 'deleteTexture'
  | 'deleteVertexArray';
type BindingName =
  'activeTexture' | 'bindBuffer' | 'bindFramebuffer' | 'bindTexture' | 'bindVertexArray';
type ShaderName =
  | 'attachShader'
  | 'compileShader'
  | 'getProgramInfoLog'
  | 'getProgramParameter'
  | 'getUniformLocation'
  | 'linkProgram'
  | 'shaderSource'
  | 'useProgram';
type UniformName = 'uniform1f' | 'uniform1i' | 'uniform2f' | 'uniform3f' | 'uniform4fv';
type DrawingName =
  | 'blendEquation'
  | 'blendFunc'
  | 'clear'
  | 'clearDepth'
  | 'colorMask'
  | 'depthFunc'
  | 'depthMask'
  | 'disable'
  | 'drawArrays'
  | 'drawArraysInstanced'
  | 'enable'
  | 'isContextLost'
  | 'pixelStorei'
  | 'viewport';
type FillingName =
  | 'texImage2D'
  | 'texSubImage3D'
  | 'bufferData'
  | 'bufferSubData'
  | 'enableVertexAttribArray'
  | 'framebufferTextureLayer'
  | 'generateMipmap'
  | 'texParameteri'
  | 'texStorage3D'
  | 'vertexAttribDivisor'
  | 'vertexAttribPointer';
type TextureNumber =
  | 'CLAMP_TO_EDGE'
  | 'LINEAR'
  | 'LINEAR_MIPMAP_LINEAR'
  | 'TEXTURE0'
  | 'TEXTURE_2D'
  | 'TEXTURE_2D_ARRAY'
  | 'TEXTURE_MAG_FILTER'
  | 'TEXTURE_MIN_FILTER'
  | 'TEXTURE_WRAP_S'
  | 'TEXTURE_WRAP_T';
type FormatNumber = 'FLOAT' | 'RGBA' | 'RGBA8' | 'UNPACK_PREMULTIPLY_ALPHA_WEBGL' | 'UNSIGNED_BYTE';
type ShaderNumber =
  | 'ARRAY_BUFFER'
  | 'COLOR_BUFFER_BIT'
  | 'DYNAMIC_DRAW'
  | 'FRAGMENT_SHADER'
  | 'FRAMEBUFFER'
  | 'LINK_STATUS'
  | 'STATIC_DRAW'
  | 'VERTEX_SHADER';
type PaintingNumber =
  | 'ALWAYS'
  | 'BLEND'
  | 'COLOR_ATTACHMENT0'
  | 'DEPTH_BUFFER_BIT'
  | 'DEPTH_TEST'
  | 'FUNC_ADD'
  | 'GEQUAL'
  | 'LEQUAL'
  | 'MAX'
  | 'MIN'
  | 'ONE'
  | 'ONE_MINUS_SRC_ALPHA'
  | 'TRIANGLES'
  | 'TRIANGLE_STRIP';

/** What this surface asks a graphics context for. */
export type GraphicsCard = Pick<
  WebGL2RenderingContext,
  CreatingName | DeletingName | BindingName | ShaderName | UniformName | DrawingName | FillingName
> &
  Readonly<Record<CardNumber, number>> & { readonly canvas: { width: number; height: number } };

export type CardNumber = TextureNumber | FormatNumber | ShaderNumber | PaintingNumber;

/** A canvas as far as it leads to the graphics card. */
export interface CardCanvas {
  readonly getContext: (kind: 'webgl2', settings: WebGLContextAttributes) => GraphicsCard | null;
}

/** Tells what happens to its context. */
export interface WatchedCanvas {
  readonly addEventListener: (
    type: 'webglcontextlost' | 'webglcontextrestored',
    listener: (event: Pick<Event, 'preventDefault'>) => void,
  ) => void;
}
