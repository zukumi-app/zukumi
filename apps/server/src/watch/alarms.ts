import { aboutFindings, type Finding, type FindingCode } from './findings.ts';

const reminderMs = 24 * 60 * 60_000;

interface Known {
  readonly since: number;
  /** `null` as long as nobody was told. */
  toldAt: number | null;
  detail: string;
}

export interface Message {
  readonly text: string;
}

/** Decides what is worth a message: something new, something that lasts, and that it is over. */
export class Alarms {
  private readonly known = new Map<FindingCode, Known>();

  private readonly place: string;

  constructor(place: string) {
    this.place = place;
  }

  /** What to say after a look around. Has to be confirmed, so that nothing is lost on the way. */
  next(findings: readonly Finding[], now: Date): { message: Message | null; confirm: () => void } {
    const time = now.getTime();
    const current = new Map(findings.map((finding) => [finding.code, finding.detail]));
    for (const [code, detail] of current) {
      const known = this.known.get(code);
      if (known === undefined) this.known.set(code, { since: time, toldAt: null, detail });
      else known.detail = detail;
    }
    const over = [...this.known].filter(([code]) => !current.has(code));
    // Nobody has to hear of the end of something they were never told about.
    for (const [code, { toldAt }] of over) if (toldAt === null) this.known.delete(code);
    const ended = over.filter(([, { toldAt }]) => toldAt !== null);
    const due = [...this.known].filter(
      ([code, { since, toldAt }]) =>
        current.has(code) &&
        (toldAt === null
          ? time - since >= aboutFindings[code].patienceMs
          : time - toldAt >= reminderMs),
    );
    if (due.length === 0 && ended.length === 0) return { message: null, confirm: () => undefined };
    const lines = [
      ...due.map(([code, { detail }]) => `ALARM ${describe(code, detail)}`),
      ...ended.map(([code]) => `OVER ${aboutFindings[code].text}`),
    ];
    return {
      message: { text: [`Zukumi on ${this.place}`, ...lines].join('\n') },
      confirm: () => {
        for (const [, known] of due) known.toldAt = time;
        for (const [code] of ended) this.known.delete(code);
      },
    };
  }
}

export function describe(code: FindingCode, detail: string): string {
  return `${aboutFindings[code].text} (${detail})`;
}
