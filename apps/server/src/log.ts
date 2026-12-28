import { ConsoleLogger } from '@nestjs/common';

export function createLogger(): ConsoleLogger {
  return new ConsoleLogger({ json: true, flattenParams: true });
}

type Write = (message: unknown, ...details: unknown[]) => void;
type Level = 'log' | 'error' | 'warn' | 'debug' | 'verbose' | 'fatal';

/** The same logger as a plain object, which the framework expects. */
export function frameworkLogger(): Readonly<Record<Level, Write>> {
  const logger = createLogger();
  return {
    log: (message, ...details) => {
      logger.log(message, ...details);
    },
    error: (message, ...details) => {
      logger.error(message, ...details);
    },
    warn: (message, ...details) => {
      logger.warn(message, ...details);
    },
    debug: (message, ...details) => {
      logger.debug(message, ...details);
    },
    verbose: (message, ...details) => {
      logger.verbose(message, ...details);
    },
    fatal: (message, ...details) => {
      logger.fatal(message, ...details);
    },
  };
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
