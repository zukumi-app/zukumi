import { ConsoleLogger } from '@nestjs/common';

export function createLogger(): ConsoleLogger {
  return new ConsoleLogger({ json: true, flattenParams: true });
}

/** Describes an unexpected error without its message, which may contain user data. */
export function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { error: typeof error };
  const frames = error.stack?.split('\n').filter((line) => /^\s+at /.test(line)) ?? [];
  return {
    error: error.name,
    ...('code' in error && typeof error.code === 'string' && { errorCode: error.code }),
    frames: frames.map((line) => line.trim()),
    ...(error.cause !== undefined && { cause: describeError(error.cause) }),
  };
}
