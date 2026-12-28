import { inject, provide, type ComputedRef, type InjectionKey } from 'vue';

export type TooltipSide = 'top' | 'right' | 'bottom' | 'left';

const key: InjectionKey<ComputedRef<TooltipSide>> = Symbol('tooltip side');

/** Lets every tooltip within a bar open towards the board. */
export function provideTooltipSide(side: ComputedRef<TooltipSide>): void {
  provide(key, side);
}

export const useTooltipSide = (): ComputedRef<TooltipSide> | undefined => inject(key, undefined);
