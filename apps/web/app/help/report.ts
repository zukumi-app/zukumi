import { idSchema } from '@zukumi/model';
import type { ProblemReport } from '@zukumi/model/service';
import { command } from '../api/request';

/** Answers `undefined` for something that is no complete number. Leaving it out is fine. */
export function readRequestId(input: string): string | null | undefined {
  const entered = input.trim().toLowerCase();
  if (entered === '') return null;
  return idSchema.safeParse(entered).data;
}

/** Marks in the order in which they decide, because browsers also name the ones they descend from. */
const marks = [
  { mark: 'Edg', name: 'Edge' },
  { mark: 'OPR', name: 'Opera' },
  { mark: 'Firefox', name: 'Firefox' },
  { mark: 'FxiOS', name: 'Firefox' },
  { mark: 'CriOS', name: 'Chrome' },
  { mark: 'Chrome', name: 'Chrome' },
  { mark: 'Version', name: 'Safari' },
] as const;
const longestDescription = 100;

/** Name, version and system. The full text of a browser is longer than a report may be. */
export function describeBrowser(userAgent: string): string {
  const system = /\(([^)]*)\)/.exec(userAgent)?.[1] ?? '';
  const found = marks.flatMap(({ mark, name }) => {
    const version = new RegExp(`\\b${mark}/(\\d+)`).exec(userAgent)?.[1];
    return version === undefined ? [] : [`${name} ${version}`];
  });
  const [browser = 'Unknown'] = found;
  return `${browser} (${system})`.slice(0, longestDescription);
}

export function sendReport(body: ProblemReport): Promise<void> {
  return command('/api/problems', { method: 'POST', body });
}
