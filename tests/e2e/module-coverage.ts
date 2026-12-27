import { createHash } from 'node:crypto';
import type { BundledModule } from './bundle.ts';
import type { ScriptCoverage } from './coverage.ts';

export const checksumOf = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Where a page claims to have the modules from that a test has bundled and given to it. */
export const modulesUrl = 'http://modules.invalid/modules.js';

/**
 * The runs of each module within the script that holds them, as if it had been a script of its own.
 * What surrounds the module says nothing about it.
 */
export function cutModules(
  modules: readonly BundledModule[],
  source: string,
  functions: ScriptCoverage['functions'],
): ScriptCoverage[] {
  return modules.flatMap(({ code }) => {
    const start = source.indexOf(code);
    if (start === -1) return [];
    const end = start + code.length;
    const inside = functions.filter(({ ranges: [whole] }) => {
      return whole !== undefined && whole.startOffset >= start && whole.endOffset <= end;
    });
    const moved = inside.map(({ ranges }) => ({
      ranges: ranges.map(({ startOffset, endOffset, count }) => ({
        ...{ startOffset: startOffset - start, endOffset: endOffset - start, count },
      })),
    }));
    const checksum = checksumOf(code);
    const itself = { ranges: [{ startOffset: 0, endOffset: code.length, count: 1 }] };
    return [{ path: `/${checksum}.js`, checksum, functions: [itself, ...moved] }];
  });
}
