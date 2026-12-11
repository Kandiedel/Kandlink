import { z } from 'zod';

/** Thrown at startup when environment variables are missing or invalid. */
export class InvalidEnvironmentError extends Error {
  override readonly name = 'InvalidEnvironmentError';

  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(
      `Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`,
    );
    this.issues = issues;
  }
}

export type EnvSource = Readonly<Record<string, string | undefined>>;

/**
 * Validates environment variables against a Zod schema.
 *
 * Error messages name the variable and the problem but never echo its value, because
 * values may be secrets and startup errors end up in logs.
 */
export function parseEnv<Schema extends z.ZodType>(
  schema: Schema,
  source: EnvSource,
): z.output<Schema> {
  const result = schema.safeParse(source);
  if (result.success) {
    return result.data;
  }
  const issues = result.error.issues.map((issue) => {
    const variable = issue.path.map(String).join('.') || '(root)';
    return `${variable}: ${issue.message}`;
  });
  throw new InvalidEnvironmentError(issues);
}

/** A non-empty string with surrounding whitespace removed. */
export const requiredString = z
  .string({ error: (issue) => (issue.input === undefined ? 'is required' : 'must be a string') })
  .trim()
  .min(1, 'is required');
