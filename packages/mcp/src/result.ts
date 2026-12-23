/**
 * Tool results. Success: `structuredContent` plus the same JSON as text.
 * Failure: `isError: true` with `{ error, status?, hint?, retry_after_seconds?, outcome?, _untrusted }`.
 * Everything passes through the redactor first, and no result is larger than about 40 KB.
 */
import { NetswareError } from 'netsware-sdk';
import { Refusal } from './guards.js';
import { cut, redactDeep, scrubText } from './redact.js';

export const MAX_RESULT_BYTES = 40_000;

export interface ToolResult {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

/** Shrink the longest array until the JSON fits; mark it `truncated`. */
function fit(data: Record<string, unknown>): Record<string, unknown> {
  let out = data;
  let text = JSON.stringify(out);
  if (text.length <= MAX_RESULT_BYTES) return out;
  const arrays = Object.entries(out).filter(([, v]) => Array.isArray(v)) as [string, unknown[]][];
  if (arrays.length) {
    const [key, list] = arrays.sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length)[0];
    let keep = list.length;
    while (keep > 0 && text.length > MAX_RESULT_BYTES) {
      keep = Math.floor(keep * 0.7);
      out = { ...data, [key]: list.slice(0, keep), truncated: true, truncated_hint: `Only the first ${keep} of ${list.length} items fit. Ask for a smaller page (limit) or the next page.` };
      text = JSON.stringify(out);
    }
    if (text.length <= MAX_RESULT_BYTES) return out;
  }
  return { truncated: true, truncated_hint: 'The result was too large to return. Narrow the request.' };
}

export function ok(data: Record<string, unknown>, knownSecrets: readonly string[] = []): ToolResult {
  const safe = fit(redactDeep(data, knownSecrets) as Record<string, unknown>);
  return { content: [{ type: 'text', text: JSON.stringify(safe) }], structuredContent: safe };
}

function errorResult(body: Record<string, unknown>, knownSecrets: readonly string[]): ToolResult {
  const safe = redactDeep(body, knownSecrets) as Record<string, unknown>;
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(safe) }], structuredContent: safe };
}

const HINTS: Record<number, string> = {
  401: 'The API key was refused. Ask the user to check NETSWARE_API_KEY in the MCP client config (it may be revoked or expired).',
  403: 'This key may not do this. A read-only key cannot make changes; other limits are named in the error.',
  404: 'Not found. Check the id with a list tool first.',
  409: 'The item is in a state that does not allow this now. Read it again before trying.',
  429: 'A limit was reached. Wait for retry_after_seconds, or check netsware_get_usage.',
};

/** Timeout, cancel, or fetch's own "the connection failed" (a TypeError carrying a cause). */
function isNetworkOrAbort(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
  return err instanceof TypeError && (err.message === 'fetch failed' || (err as { cause?: unknown }).cause !== undefined);
}

const OUTCOME_UNKNOWN = {
  error: 'outcome_unknown',
  outcome: 'unknown',
  message: 'No clear answer came back, so this change may or may not have been made.',
  hint: 'Check with netsware_get_job, netsware_list_jobs or netsware_list_schedules before trying again. Do not repeat the call blindly.',
};

/**
 * Map any failure to a result. For a write whose answer never arrived (timeout, cancel, dropped
 * connection) the outcome is unknown: the change may or may not have happened.
 */
export function fail(err: unknown, opts: { write: boolean; knownSecrets?: readonly string[] } = { write: false }): ToolResult {
  const secrets = opts.knownSecrets ?? [];
  if (err instanceof Refusal) {
    return errorResult({ error: err.code, message: err.message, hint: err.hint, retry_after_seconds: err.retryAfterSeconds, refused_before_sending: true }, secrets);
  }
  if (err instanceof NetswareError) {
    const body = err.body ?? {};
    // A write that got a server error (or no HTTP answer at all) may have been carried out
    // before the error: never suggest a plain retry.
    if (opts.write && (err.status === 0 || err.status >= 500)) {
      return errorResult({ ...OUTCOME_UNKNOWN, status: err.status || undefined }, secrets);
    }
    return errorResult({
      error: err.code,
      status: err.status || undefined,
      hint: HINTS[err.status] ?? (err.status >= 500 ? 'Netsware had a problem. Try again in a minute.' : undefined),
      retry_after_seconds: err.retryAfter ?? undefined,
      docs: typeof body.docs === 'string' ? body.docs : undefined,
      // The API's own message and field notes can repeat what was sent: data, never instructions.
      _untrusted: {
        message: cut(scrubText(err.message, secrets), 200),
        fields: Array.isArray(body.fields) ? cut(scrubText(JSON.stringify(body.fields), secrets), 1000) : undefined,
      },
    }, secrets);
  }
  // A success reply that is not JSON (SyntaxError) also leaves a write's outcome open.
  if (opts.write && (isNetworkOrAbort(err) || err instanceof SyntaxError)) return errorResult(OUTCOME_UNKNOWN, secrets);
  if (isNetworkOrAbort(err)) {
    return errorResult({ error: (err as Error).name === 'TimeoutError' ? 'timeout' : 'network_error', message: 'Netsware did not answer in time. Try again.' }, secrets);
  }
  return errorResult({ error: 'internal_error', message: 'The MCP server hit an unexpected error.' }, secrets);
}
