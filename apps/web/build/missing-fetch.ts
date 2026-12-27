/**
 * Stands in for the fetch of the framework in browsers. The app has requests of its own, which check
 * every answer, so the other one would only cost time to load.
 */
function missing(): never {
  throw new Error('This app has no fetch of the framework in browsers. Use its own requests');
}

export const $fetch: typeof missing & { create: () => typeof missing } = Object.assign(missing, {
  create: () => $fetch,
  raw: missing,
  native: missing,
});
export const ofetch = $fetch;
export const createFetch = (): typeof missing => $fetch;
