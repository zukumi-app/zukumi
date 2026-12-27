/** A key as it is printed. A sign is an image to screen readers, which say its name. */
export interface KeyCap {
  value: string;
  role?: 'img';
  'aria-label'?: string;
}
