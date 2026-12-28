/** Long enough for a healthy browser, short enough for whoever waits. */
const longest = 2_000;

/** For storage that may never answer. The work goes on, only nobody waits for it any more. */
export function withinTime<T, F>(work: Promise<T>, otherwise: F): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const end = new Promise<F>((resolve) => {
    timer = setTimeout(() => {
      resolve(otherwise);
    }, longest);
  });
  return Promise.race([work, end]).finally(() => {
    clearTimeout(timer);
  });
}
