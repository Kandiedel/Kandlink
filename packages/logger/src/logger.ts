import { pino } from 'pino';
import { z } from 'zod';

import { redact, scrubText } from './redact.ts';

import type { DestinationStream, Logger } from 'pino';

export const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export const logLevelSchema = z.enum(logLevels, {
  error: `must be one of: ${logLevels.join(', ')}`,
});
export type LogLevel = z.output<typeof logLevelSchema>;

export interface LoggerOptions {
  /** Name of the service, e.g. `web` or `redirect`; added to every log line. */
  readonly service: string;
  readonly level: LogLevel;
}

export type { Logger };

/**
 * Creates a JSON logger. Every log object and message passes through `redact`, so that
 * passwords, tokens, API keys, session IDs, full IP addresses and email addresses never
 * reach the output, even when a caller passes them by mistake.
 */
export function createLogger(options: LoggerOptions, destination?: DestinationStream): Logger {
  const pinoOptions = {
    level: options.level,
    base: { service: options.service },
    timestamp: pino.stdTimeFunctions.isoTime,
    // `redact` already turns errors into plain objects (keeping `cause` nested); pino's
    // default error serializer would flatten them again.
    serializers: { err: (error: unknown) => error },
    formatters: {
      level: (label: string) => ({ level: label }),
      log: (object: Record<string, unknown>) => toRecord(redact(object)),
      bindings: (bindings: Record<string, unknown>) => toRecord(redact(bindings)),
    },
    hooks: {
      logMethod(args: Parameters<pino.LogFn>, method: pino.LogFn): void {
        const scrubbed = args.map((arg: unknown) =>
          typeof arg === 'string' ? scrubText(arg) : arg,
        );
        Reflect.apply(method, this, scrubbed);
      },
    },
  } satisfies pino.LoggerOptions;
  const logger = destination === undefined ? pino(pinoOptions) : pino(pinoOptions, destination);
  redactChildBindings(logger);
  return logger;
}

/**
 * pino applies `formatters.bindings` only to the root bindings, not to `logger.child()`
 * bindings. Wrapping `child` closes that gap; children inherit the wrapper because pino
 * creates them with `Object.create(parent)`.
 */
function redactChildBindings(logger: Logger): void {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the right `this` via Reflect.apply below
  const createChild = logger.child;
  Object.defineProperty(logger, 'child', {
    value: function child(
      this: Logger,
      bindings: pino.Bindings,
      options?: pino.ChildLoggerOptions,
    ) {
      return Reflect.apply(createChild, this, [toRecord(redact(bindings)), options]);
    },
  });
}

function toRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : { value };
}
