import type { ValkeyClient } from './client.ts';
import type { ScriptRunner } from './limiter.ts';

/** Runs rate limit scripts on a Valkey client. */
export function valkeyScriptRunner(client: ValkeyClient): ScriptRunner {
  return (script, keys, args) => client.eval(script, { keys: [...keys], arguments: [...args] });
}
