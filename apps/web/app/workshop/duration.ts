import { limits } from '@zukumi/model';

const second = 1000;
const minute = 60 * second;

/** Offered in minutes. */
export const timerSuggestions = [1, 3, 5, 10, 15] as const;

/** Minutes and seconds, with hours only if needed. Zero appears exactly when the time is over. */
export function clockText(milliseconds: number): string {
  const total = Math.ceil(milliseconds / second);
  const [hours, minutes, seconds] = [
    Math.floor(total / 3600),
    Math.floor(total / 60) % 60,
    total % 60,
  ];
  const two = (value: number) => String(value).padStart(2, '0');
  return hours === 0
    ? `${String(minutes)}:${two(seconds)}`
    : `${String(hours)}:${two(minutes)}:${two(seconds)}`;
}

/** "2 minutes and 30 seconds", for screen readers. */
export function spokenDuration(milliseconds: number, language: string): string {
  const total = Math.ceil(milliseconds / second);
  const parts = [
    { unit: 'hour', value: Math.floor(total / 3600) },
    { unit: 'minute', value: Math.floor(total / 60) % 60 },
    { unit: 'second', value: total % 60 },
  ].filter(({ value }) => value > 0);
  const texts = parts.map(({ unit, value }) =>
    new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'long' }).format(value),
  );
  return new Intl.ListFormat(language).format(texts);
}

/** Milliseconds, or `null` if the server would refuse them. */
export function durationFrom(minutes: number, seconds: number): number | null {
  const duration = minutes * minute + seconds * second;
  const isPossible =
    Number.isInteger(duration) &&
    minutes >= 0 &&
    seconds >= 0 &&
    duration >= limits.shortestTimerMs &&
    duration <= limits.longestTimerMs;
  return isPossible ? duration : null;
}
