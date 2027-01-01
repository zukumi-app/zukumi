/** Width and outline of each character, in thousandths of the font size and upwards from the baseline. */
export type Glyphs = Readonly<Record<string, GlyphOutline>>;

/** Straight lines (`L`) and quadratic curves (`Q`) of closed shapes, always with both coordinates. */
export type GlyphOutline = readonly [advance: number, outline: string];

const faces = {
  regular: () => import('./generated/glyphs/regular.ts'),
  bold: () => import('./generated/glyphs/bold.ts'),
  italic: () => import('./generated/glyphs/italic.ts'),
  bold_italic: () => import('./generated/glyphs/bold-italic.ts'),
  mono: () => import('./generated/glyphs/mono.ts'),
};
export type GlyphFace = keyof typeof faces;

/** Loads the outlines of a font on the board, which only documents with their own letters need. */
export async function loadGlyphs(face: GlyphFace): Promise<Glyphs> {
  return (await faces[face]()).glyphs;
}
