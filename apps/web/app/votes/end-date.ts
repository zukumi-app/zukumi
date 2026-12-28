import { limits } from '@zukumi/model';

const day = 24 * 60 * 60_000;

/** The same hour tomorrow, as a field for date and time writes it. */
export function usualEnd(now: number): string {
  return fieldValue(now + day).replace(/\d\d$/, '00');
}

/** First and last moment a vote can end at. */
export function endRange(now: number): { readonly min: string; readonly max: string } {
  return { min: fieldValue(now), max: fieldValue(now + limits.longestVoteMs) };
}

/** `null` if the server would refuse it. */
export function endFrom(value: string, now: number): string | null {
  const end = new Date(value).getTime();
  const isPossible = end > now && end <= now + limits.longestVoteMs;
  return isPossible ? new Date(end).toISOString() : null;
}

/** Whether a vote names its end. A shorter one counts down instead. */
export function isOverDays(end: string, now: number): boolean {
  return Date.parse(end) - now > limits.longestTimerMs;
}

/** "Friday, 25 December, 17:00" */
export function endText(end: string, language: string): string {
  return new Intl.DateTimeFormat(language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(end));
}

/** Local time without a zone, YYYY-MM-DDTHH:mm. */
function fieldValue(time: number): string {
  const date = new Date(time);
  const two = (value: number): string => String(value).padStart(2, '0');
  const [year, month, dayOfMonth] = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  const clock = `${two(date.getHours())}:${two(date.getMinutes())}`;
  return `${String(year)}-${two(month)}-${two(dayOfMonth)}T${clock}`;
}
