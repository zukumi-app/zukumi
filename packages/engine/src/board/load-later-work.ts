/** Nobody changes anything with it before the board can be seen. */
export const loadLaterWork = () => import('./later-work.ts');
export type LaterWork = Awaited<ReturnType<typeof loadLaterWork>>;
