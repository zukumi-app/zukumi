import type { Curl } from '../kinds/curl.ts';
import type { PaperLook } from './paper-look.ts';

/**
 * Height above the board from 0 to 1. Both places run from 0 to 1, from the left and the top. The
 * corners bend more than the middle, so the lower edge is curved.
 */
export function heightAt({ left, right }: Curl, u: number, v: number, look: PaperLook): number {
  return (left * (1 - u) ** 2 + right * u ** 2) * v ** look.bend;
}

/**
 * Factor on the colour of the paper. Between the adhesive edge and the lower edge lies a hollow that
 * gets less light, the raised edge gets more.
 */
export function lightAt({ left, right }: Curl, u: number, v: number, look: PaperLook): number {
  const raised = v ** look.bend;
  const hollow = 4 * v * (1 - v) * (1 - raised);
  const change = (look.lightest - 1) * raised - (1 - look.darkest) * hollow;
  return 1 + (left + (right - left) * u) * change;
}
