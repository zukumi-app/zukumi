/** Time of the server. Nothing else decides about deadlines. */
export interface Clock {
  now: () => Date;
}

export function createClock(offsetMs = 0): Clock {
  return { now: () => new Date(Date.now() + offsetMs) };
}
