/** What most cards need, without a calendar. */
export interface DueChoices {
  readonly today: string;
  readonly tomorrow: string;
  readonly nextWeek: string;
}

/** Years the calendar offers around this one. Without limits it lists thousands of them. */
const yearsBack = 5;
const yearsAhead = 10;

const isoDate = (year: number, month: number, day: number): string => {
  const date = new Date(year, month, day);
  const parts = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  return parts.map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
};

/** Days as the person counts them, whatever the time zone. The next week begins on Monday. */
export function dueChoices(now: Date): DueChoices {
  const inDays = (days: number): string =>
    isoDate(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return {
    today: inDays(0),
    tomorrow: inDays(1),
    nextWeek: inDays(now.getDay() === 0 ? 1 : 8 - now.getDay()),
  };
}

/** First and last day to choose from. A date from before that stays within. */
export function dueRange(now: Date, due: string | null): { min: string; max: string } {
  const first = isoDate(now.getFullYear() - yearsBack, 0, 1);
  const last = isoDate(now.getFullYear() + yearsAhead, 11, 31);
  return {
    min: due !== null && due < first ? due : first,
    max: due !== null && due > last ? due : last,
  };
}
