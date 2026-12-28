import { createRequire } from 'node:module';

/** The report of one source file as Istanbul writes it. Only its libraries look inside. */
export type FileReport = Readonly<Record<string, unknown>>;
export type Reports = Readonly<Record<string, FileReport>>;
export type Measure = 'lines' | 'functions' | 'branches';
export type Summary = Readonly<
  Record<Measure, { readonly total: number; readonly covered: number }>
>;

interface ScriptRuns {
  readonly url: string;
  readonly scriptId: string;
  readonly functions: readonly object[];
}

interface CoverageMap {
  readonly merge: (reports: Reports) => void;
  readonly toJSON: () => Reports;
  readonly getCoverageSummary: () => Summary;
}

interface MergingTool {
  readonly mergeScriptCovs: (runs: readonly ScriptRuns[]) => ScriptRuns | undefined;
}
interface ParsingTool {
  readonly parseAstAsync: (code: string) => Promise<object>;
}
interface ConvertingTool {
  readonly convert: (options: object) => Promise<Reports>;
}
interface CountingTool {
  readonly createCoverageMap: (reports?: Reports) => CoverageMap;
}

function offers<Tool>(tool: unknown, name: keyof Tool & string): tool is Tool {
  return typeof tool === 'object' && tool !== null && name in tool;
}

// The same tools that measure the unit tests, so that both parts count in the same way.
const requireTool = createRequire(createRequire(import.meta.url).resolve('@vitest/coverage-v8'));

function load<Tool>(tool: string, name: keyof Tool & string): Tool {
  const found: unknown = requireTool(tool);
  if (!offers<Tool>(found, name)) throw new Error(`This version of ${tool} has no ${name}`);
  return found;
}

export const { mergeScriptCovs } = load<MergingTool>('@bcoe/v8-coverage', 'mergeScriptCovs');
export const { parseAstAsync } = load<ParsingTool>('vitest/node', 'parseAstAsync');
export const { convert } = load<ConvertingTool>('ast-v8-to-istanbul', 'convert');
export const { createCoverageMap } = load<CountingTool>(
  '@vitest/istanbul-lib-coverage',
  'createCoverageMap',
);
