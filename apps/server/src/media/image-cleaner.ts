export const imageTypes = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ImageType = (typeof imageTypes)[number];

export interface CleanImage {
  readonly type: ImageType;
  readonly width: number;
  readonly height: number;
  readonly bytes: Uint8Array;
}

export type CleaningResult =
  | { readonly ok: true; readonly image: CleanImage }
  | { readonly ok: false; readonly code: 'unsupported_media_type' | 'invalid_image' };

/** The only way for pictures into the store. */
export interface ImageCleaner {
  /**
   * Checks type, size and structure and returns the picture without any metadata. With a side, it
   * returns the middle of it as a square of this size.
   */
  clean: (bytes: Uint8Array, squareSide?: number) => Promise<CleaningResult>;
}
