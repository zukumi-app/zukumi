const steps = [
  { unit: 'minute', milliseconds: 60_000, limit: 60 },
  { unit: 'hour', milliseconds: 3_600_000, limit: 24 },
  { unit: 'day', milliseconds: 86_400_000, limit: 7 },
] as const;

export type PastTime =
  | { readonly type: 'now' }
  | { readonly type: 'relative'; readonly text: string }
  | { readonly type: 'date'; readonly text: string };

/** Counts days in the time of the device, so that two nights are never "yesterday". */
function dayOf(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

/** "3 hours ago" within a week, otherwise the date. */
export function pastTime(time: string, now: number, language: string): PastTime {
  const elapsed = Math.max(0, now - Date.parse(time));
  const step = steps.find(({ milliseconds, limit }) => elapsed < milliseconds * limit);
  if (step === undefined) {
    const isThisYear = new Date(time).getFullYear() === new Date(now).getFullYear();
    const format = new Intl.DateTimeFormat(language, {
      day: 'numeric',
      month: 'long',
      ...(!isThisYear && { year: 'numeric' }),
    });
    return { type: 'date', text: format.format(new Date(time)) };
  }
  const amount =
    step.unit === 'day'
      ? Math.max(1, dayOf(now) - dayOf(Date.parse(time)))
      : Math.floor(elapsed / step.milliseconds);
  if (amount === 0) return { type: 'now' };
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  return { type: 'relative', text: format.format(-amount, step.unit) };
}

export type PartOfDay = 'morning' | 'day' | 'evening' | 'night';

export function partOfDay(hour: number): PartOfDay {
  if (hour < 5 || hour >= 22) return 'night';
  if (hour < 11) return 'morning';
  return hour < 18 ? 'day' : 'evening';
}
