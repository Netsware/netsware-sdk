/**
 * Start-up settings, all from environment variables. Anything
 * unclear stops the server with one clear line on stderr: never a guess, never the key itself.
 */

export type Mode = 'read' | 'write' | 'full';

export interface Limits {
  callsPerMinute: number;
  callsPerHour: number;
  writesPerHour: number;
  outboundPerHour: number;
}

export interface Config {
  apiKey: string;
  apiOrigin: string;
  mode: Mode;
  dev: boolean;
  log: boolean;
  allowVariableRefs: boolean;
  allowPlainVariableRefs: boolean;
  limits: Limits;
}

export class ConfigError extends Error {}

export const PRODUCTION_ORIGIN = 'https://app.netsware.com';
/** Live and test keys; the older `bh_` prefix still authenticates. */
export const API_KEY_RE = /^(nw|bh)_(live|test)_[0-9a-f]{40}$/;

/** Defaults are the ceiling: each limit can be set lower, never higher. */
export const DEFAULT_LIMITS: Limits = { callsPerMinute: 30, callsPerHour: 300, writesPerHour: 30, outboundPerHour: 5 };

function flag(env: NodeJS.ProcessEnv, name: string): boolean {
  const v = (env[name] ?? '').trim().toLowerCase();
  if (v === '' || v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
  if (v === '1' || v === 'true' || v === 'yes' || v === 'on') return true;
  throw new ConfigError(`${name} must be true or false.`);
}

function limit(env: NodeJS.ProcessEnv, name: string, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return max;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new ConfigError(`${name} must be a whole number from 1 to ${max}.`);
  return n;
}

/** The API address. Production only, unless NETSWARE_MCP_DEV=1. */
function origin(raw: string | undefined, dev: boolean): string {
  if (raw === undefined || raw.trim() === '') return PRODUCTION_ORIGIN;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new ConfigError('NETSWARE_API_URL is not a valid URL.');
  }
  if (u.username || u.password) throw new ConfigError('NETSWARE_API_URL must not contain a user name or password.');
  if ((u.pathname !== '/' && u.pathname !== '') || u.search || u.hash) throw new ConfigError('NETSWARE_API_URL must be an origin only, like https://app.netsware.com');
  if (!dev) {
    if (u.protocol !== 'https:' || u.hostname !== 'app.netsware.com' || u.port !== '') {
      throw new ConfigError('NETSWARE_API_URL must be https://app.netsware.com (other addresses need NETSWARE_MCP_DEV=1).');
    }
    return PRODUCTION_ORIGIN;
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
    throw new ConfigError('NETSWARE_API_URL must use https (plain http only for localhost).');
  }
  return u.origin;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const apiKey = (env.NETSWARE_API_KEY ?? '').trim();
  if (!apiKey) throw new ConfigError('NETSWARE_API_KEY is not set. Create an API key in Netsware (Developer, API Keys) and add it to your MCP client config.');
  if (!API_KEY_RE.test(apiKey)) throw new ConfigError('NETSWARE_API_KEY does not look like a Netsware API key (nw_live_... or nw_test_...).');

  const modeRaw = (env.NETSWARE_MCP_MODE ?? '').trim().toLowerCase() || 'write';
  if (modeRaw !== 'read' && modeRaw !== 'write' && modeRaw !== 'full') {
    throw new ConfigError('NETSWARE_MCP_MODE must be read, write or full.');
  }
  const dev = flag(env, 'NETSWARE_MCP_DEV');
  const logRaw = (env.NETSWARE_MCP_LOG ?? '').trim().toLowerCase();
  if (logRaw !== '' && logRaw !== 'on' && logRaw !== 'off') throw new ConfigError('NETSWARE_MCP_LOG must be on or off.');

  const allowVariableRefs = flag(env, 'NETSWARE_MCP_ALLOW_VARIABLE_REFS');
  const allowPlainVariableRefs = flag(env, 'NETSWARE_MCP_ALLOW_PLAIN_VARIABLE_REFS');
  if (allowPlainVariableRefs && !allowVariableRefs) {
    throw new ConfigError('NETSWARE_MCP_ALLOW_PLAIN_VARIABLE_REFS needs NETSWARE_MCP_ALLOW_VARIABLE_REFS=true as well.');
  }

  return {
    apiKey,
    apiOrigin: origin(env.NETSWARE_API_URL, dev),
    mode: modeRaw,
    dev,
    log: logRaw !== 'off',
    allowVariableRefs,
    allowPlainVariableRefs,
    limits: {
      callsPerMinute: limit(env, 'NETSWARE_MCP_MAX_CALLS_PER_MINUTE', DEFAULT_LIMITS.callsPerMinute),
      callsPerHour: limit(env, 'NETSWARE_MCP_MAX_CALLS_PER_HOUR', DEFAULT_LIMITS.callsPerHour),
      writesPerHour: limit(env, 'NETSWARE_MCP_MAX_WRITES_PER_HOUR', DEFAULT_LIMITS.writesPerHour),
      outboundPerHour: limit(env, 'NETSWARE_MCP_MAX_TEST_RUNS_PER_HOUR', DEFAULT_LIMITS.outboundPerHour),
    },
  };
}
