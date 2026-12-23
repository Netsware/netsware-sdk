/**
 * Input guards that run before any request.
 * A refusal is a plain result for the AI with a reason and a hint, never a thrown crash.
 */
import { randomBytes } from 'node:crypto';
import { MASK } from './redact.js';
import type { Limits } from './config.js';

export class Refusal extends Error {
  constructor(
    public code: string,
    message: string,
    public hint?: string,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

/* ── Ids ─────────────────────────────────────── */

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const ID_PATTERNS = {
  job: new RegExp(`^job_${UUID}$`),
  schedule: new RegExp(`^sch_${UUID}$`),
  group: new RegExp(`^grp_${UUID}$`),
  channel: new RegExp(`^nch_${UUID}$`),
  run: new RegExp(`^${UUID}$`),
} as const;
export const ID_EXAMPLES = {
  job: 'job_3f1c2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f',
  schedule: 'sch_3f1c2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f',
  group: 'grp_3f1c2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f',
  channel: 'nch_3f1c2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f',
  run: '3f1c2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f',
} as const;

/* ── Write inputs ───────────────────────────────────────────────────────── */

function walkStrings(value: unknown, visit: (s: string) => void, depth = 0): void {
  if (depth > 30) return;
  if (typeof value === 'string') visit(value);
  else if (Array.isArray(value)) for (const v of value) walkStrings(v, visit, depth + 1);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      visit(k);
      walkStrings(v, visit, depth + 1);
    }
  }
}

/** The AI must never write our mask back as if it were a real value. */
export function refuseMaskedValues(input: unknown): void {
  walkStrings(input, (s) => {
    if (s.includes(MASK)) {
      throw new Refusal('redacted_value', `The input contains "${MASK}". That is a hidden value, not the real one.`,
        'Leave out fields you do not want to change. Credentials can only be set in the Netsware dashboard.');
    }
  });
}

const REF_RE = /\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/g;

/** Every `{{NAME}}` in a write input (url, headers, payload, steps). */
export function variableRefs(input: unknown): { names: string[]; any: boolean } {
  const names = new Set<string>();
  let any = false;
  walkStrings(input, (s) => {
    if (s.includes('{{')) any = true;
    for (const m of s.matchAll(REF_RE)) names.add(m[1]);
  });
  return { names: [...names], any };
}

export interface VariableInfo {
  name: string;
  is_secret: boolean;
  allowed_destinations: string[] | null;
}

/** Same matching as the Netsware server uses for a secret's allowed destinations. */
export function hostAllowed(host: string, entries: readonly string[]): boolean {
  const h = host.toLowerCase();
  if (!h) return false;
  return entries.some((raw) => {
    const entry = raw.trim().toLowerCase().replace(/^\*/, '');
    if (!entry) return false;
    if (entry.startsWith('.')) return h === entry.slice(1) || h.endsWith(entry);
    return h === entry || h.endsWith(`.${entry}`);
  });
}

/** The variables a job in `group` resolves: the group's own override global ones of the same name, as on the server. */
export function resolveVariables(global: VariableInfo[], group: VariableInfo[]): VariableInfo[] {
  const byName = new Map(global.map((v) => [v.name, v]));
  for (const v of group) byName.set(v.name, v);
  return [...byName.values()];
}

/**
 * Variable references. Off by default: any `{{` is refused. When allowed,
 * a secret may only go to a host on its own `allowed_destinations`, and plain variables need a
 * second opt-in. This is the MCP server's own policy, applied to every job it writes.
 */
export function checkVariableRefs(
  input: unknown,
  destinationHosts: string[],
  opts: { allow: boolean; allowPlain: boolean },
  variables: VariableInfo[] | null,
): void {
  const refs = variableRefs(input);
  if (!refs.any) return;
  if (!opts.allow) {
    throw new Refusal('variable_refs_off', 'Variable references ({{NAME}}) are turned off in this MCP server.',
      'Ask the user to add the reference in the Netsware dashboard, or to set NETSWARE_MCP_ALLOW_VARIABLE_REFS=true.');
  }
  if (variables === null) throw new Refusal('variable_check_failed', 'Could not read the variables to check this reference.');
  if (refs.names.length === 0) throw new Refusal('variable_ref_invalid', 'A "{{" was found that is not a valid {{NAME}} reference.');
  for (const name of refs.names) {
    const matches = variables.filter((v) => v.name === name);
    if (matches.length === 0) throw new Refusal('variable_unknown', `There is no variable named ${name}.`);
    for (const v of matches) {
      if (v.is_secret) {
        const allowed = v.allowed_destinations ?? [];
        if (allowed.length === 0 || destinationHosts.length === 0 || destinationHosts.some((h) => !hostAllowed(h, allowed))) {
          throw new Refusal('secret_destination', `The secret ${name} is not allowed to be sent to this address.`,
            'In the Netsware dashboard, add this host to the secret\'s allowed destinations first.');
        }
      } else if (!opts.allowPlain) {
        throw new Refusal('plain_variable_refs_off', `${name} is a plain variable; references to plain variables are turned off.`,
          'Set NETSWARE_MCP_ALLOW_PLAIN_VARIABLE_REFS=true to allow them.');
      }
    }
  }
}

/* ── Local limits ────────────────────────────────────────────── */

export type CallKind = 'read' | 'write' | 'outbound';

export class RateLimiter {
  private calls: number[] = [];
  private writes: number[] = [];
  private outbound: number[] = [];

  constructor(private limits: Limits, private now: () => number = Date.now) {}

  /** Records the call, or throws a Refusal with the wait in seconds. */
  take(kind: CallKind): void {
    const t = this.now();
    const prune = (list: number[], windowMs: number) => list.filter((x) => t - x < windowMs);
    this.calls = prune(this.calls, 3_600_000);
    this.writes = prune(this.writes, 3_600_000);
    this.outbound = prune(this.outbound, 3_600_000);
    const lastMinute = this.calls.filter((x) => t - x < 60_000);
    const wait = (list: number[], windowMs: number, max: number) => Math.max(1, Math.ceil((list[list.length - max] + windowMs - t) / 1000));
    if (lastMinute.length >= this.limits.callsPerMinute) this.slowDown(wait(lastMinute, 60_000, this.limits.callsPerMinute), 'calls a minute');
    if (this.calls.length >= this.limits.callsPerHour) this.slowDown(wait(this.calls, 3_600_000, this.limits.callsPerHour), 'calls an hour');
    if (kind !== 'read' && this.writes.length >= this.limits.writesPerHour) this.slowDown(wait(this.writes, 3_600_000, this.limits.writesPerHour), 'change calls an hour');
    if (kind === 'outbound' && this.outbound.length >= this.limits.outboundPerHour) {
      this.slowDown(wait(this.outbound, 3_600_000, this.limits.outboundPerHour), 'test runs and retries an hour');
    }
    this.calls.push(t);
    if (kind !== 'read') this.writes.push(t);
    if (kind === 'outbound') this.outbound.push(t);
  }

  private slowDown(seconds: number, what: string): never {
    throw new Refusal('local_limit', `This MCP server's limit on ${what} is reached.`, `Wait ${seconds} seconds before the next call.`, seconds);
  }
}

/* ── Two-step deletes ─────────────────────── */

/**
 * The confirm token stops one-shot accidents only: the same AI can make the second call. The
 * human gate is the MCP client's own approval prompt for destructive tools.
 */
export class ConfirmTokens {
  private tokens = new Map<string, { tool: string; id: string; expires: number }>();

  constructor(private now: () => number = Date.now, private ttlMs = 60_000) {}

  issue(tool: string, id: string): string {
    const t = this.now();
    for (const [k, v] of this.tokens) if (v.expires <= t) this.tokens.delete(k);
    const token = randomBytes(16).toString('hex');
    this.tokens.set(token, { tool, id, expires: t + this.ttlMs });
    return token;
  }

  /** Single use: a token is gone after the first check, valid or not. */
  consume(token: string, tool: string, id: string): void {
    const entry = this.tokens.get(token);
    this.tokens.delete(token);
    if (!entry || entry.expires <= this.now() || entry.tool !== tool || entry.id !== id) {
      throw new Refusal('confirm_invalid', 'This confirm_token is not valid for this delete (wrong item, already used, or older than 60 seconds).',
        'Call the tool again without confirm_token to get a fresh preview and token.');
    }
  }
}
