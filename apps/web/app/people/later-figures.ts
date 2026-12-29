import { loadEngineParts } from '../board/engine-parts';
import { useLaterCode, type LaterCode } from '../loading/later-code';
import type { FiguresSurroundings } from './figure-ground';
import type { Figures } from './use-figures';

/** Figures and people in charge, whose code loads after everything that is needed first. */
export function useLaterFigures(surroundings: FiguresSurroundings): LaterCode<Figures> {
  return useLaterCode(async () => {
    const [{ useFigures }] = await Promise.all([import('./use-figures'), loadEngineParts()]);
    return () => useFigures(surroundings);
  });
}
