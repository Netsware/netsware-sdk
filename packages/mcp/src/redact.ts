/**
 * Redaction and fencing. Every tool result passes through
 * `redactDeep` before it reaches the AI, both the structured copy and the text copy. The rule is
 * one-way: a value we cannot prove harmless is masked.
 */

export const MASK = '[redacted]';

/** Credential-looking values, masked wherever they appear in free text. */
const VALUE_PATTERNS: RegExp[] = [
  /\b(nw|bh)_(live|test)_[0-9a-f]{40}\b/g, // Netsware API keys
  /\bBearer\s+[^\s"',;]+/gi,
  /\bBasic\s+[^\s"',;]+/gi,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, // JWT
  /\bsk_[A-Za-z0-9_]+/g,
  /\bghp_[A-Za-z0-9_]+/g,
  /\bxox[abp]-[\w-]+/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bwhsec_[A-Za-z0-9_]+/g,
];

/**
 * A long run of token-like characters (in a host label or path segment): 24+ characters that mix
 * letters and digits (UUIDs included), or 32+ without a hyphen. A readable slug such as
 * send-daily-summary-to-team stays visible.
 */
function isLongToken(s: string): boolean {
  if (!/^[A-Za-z0-9_\-:]{24,}$/.test(s)) return false;
  return (/[0-9]/.test(s) && /[A-Za-z]/.test(s)) || (s.length >= 32 && !s.includes('-'));
}
const LONG_TOKEN = { test: isLongToken };

/** Hosts whose URL path itself is the credential (whoever knows it can post). */
function isCapabilityHost(host: string, path: string): boolean {
  const h = host.toLowerCase();
  if (h === 'hooks.slack.com' || h === 'hooks.zapier.com' || h === 'chat.googleapis.com' || h === 'maker.ifttt.com') return true;
  if ((h === 'discord.com' || h === 'discordapp.com' || h.endsWith('.discord.com')) && path.startsWith('/api/webhooks')) return true;
  if (h.endsWith('.webhook.office.com') || h === 'outlook.office.com') return true;
  if (h === 'api.telegram.org') return true;
  if (/^hook\.[a-z0-9-]+\.make\.com$/.test(h) || h === 'hook.make.com' || h === 'hook.integromat.com') return true;
  if (h === 'script.google.com') return true;
  if (h.endsWith('.m.pipedream.net') || h.endsWith('.pipedream.net')) return true;
  return false;
}

/** Known secrets and credential-looking values masked; URLs left as they are. */
function scrubPatterns(text: string, knownSecrets: readonly string[]): string {
  let out = text;
  for (const secret of knownSecrets) {
    if (secret.length >= 6) out = out.split(secret).join(MASK);
  }
  for (const re of VALUE_PATTERNS) out = out.replace(re, MASK);
  return out;
}

/**
 * Any scheme (https, wss, ftp...), also with JSON-escaped slashes (a backslash before each
 * slash). The scheme is bounded (31 characters) and there is no word-boundary anchor, so the scan
 * stays linear on long text and also finds a URL glued to a word (like callback_ then a URL).
 */
const URL_IN_TEXT = /[a-z][a-z0-9+.-]{0,30}:(?:\/\/|\\\/\\\/)[^\s"'<>`]+/gi;

/**
 * Mask credential-looking values, any of the given known secrets, and the secret parts of every
 * URL inside a piece of free text (response bodies and error messages can quote URLs).
 */
export function scrubText(text: string, knownSecrets: readonly string[] = []): string {
  return scrubPatterns(text, knownSecrets).replace(URL_IN_TEXT, (u) => redactUrl(u.replace(/\\\//g, '/'), knownSecrets));
}

/** A URL with userinfo, every query value, the fragment and any capability path masked. */
export function redactUrl(raw: string, knownSecrets: readonly string[] = []): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    // Not parseable (bad port, odd scheme): still hide userinfo, query and fragment.
    const masked = raw.replace(/\/\/[^/?#\s]*@/, `//${MASK}@`).replace(/\?[^#]*/, `?${MASK}`).replace(/#.*$/, `#${MASK}`);
    return scrubPatterns(masked, knownSecrets);
  }
  const userinfo = u.username || u.password ? `${MASK}@` : '';
  const host = u.host
    .split('.')
    .map((label) => (LONG_TOKEN.test(label) ? MASK : label))
    .join('.');
  let path: string;
  if (isCapabilityHost(u.hostname, u.pathname)) {
    const first = u.pathname.split('/').filter(Boolean)[0];
    path = first && !LONG_TOKEN.test(first) && !/^bot/i.test(first) ? `/${first}/${MASK}` : `/${MASK}`;
  } else {
    path = u.pathname
      .split('/')
      .map((seg) => (LONG_TOKEN.test(decodeURIComponentSafe(seg)) ? MASK : seg))
      .join('/');
  }
  const query = [...u.searchParams.keys()].length
    ? `?${[...new Set(u.searchParams.keys())].map((k) => `${encodeURIComponent(k)}=${MASK}`).join('&')}`
    : '';
  // A fragment is kept only when it is a plain page anchor (like #schedules).
  const hash = u.hash ? (/^#[a-z][a-z-]{0,31}$/i.test(u.hash) ? u.hash : `#${MASK}`) : '';
  return scrubPatterns(`${u.protocol}//${userinfo}${host}${path}${query}${hash}`, knownSecrets);
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** True when a value is only `{{VAR}}` references (optionally after a Bearer/Basic/Token word). */
export function isOnlyVariableRefs(value: string): boolean {
  if (!/\{\{\s*[A-Z][A-Z0-9_]*\s*\}\}/.test(value)) return false;
  const rest = value.replace(/\{\{\s*[A-Z][A-Z0-9_]*\s*\}\}/g, '').trim();
  return rest === '' || /^(Bearer|Basic|Token)$/i.test(rest);
}

/** Header names whose values are not credentials; their values are still scrubbed. */
const PLAIN_HEADERS = new Set(['content-type', 'accept', 'user-agent']);

export function redactHeaders(headers: unknown, knownSecrets: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers || typeof headers !== 'object') return out;
  for (const [name, value] of Object.entries(headers as Record<string, unknown>)) {
    const v = typeof value === 'string' ? value : JSON.stringify(value);
    if (PLAIN_HEADERS.has(name.toLowerCase())) out[name] = scrubText(v, knownSecrets);
    else out[name] = isOnlyVariableRefs(v) ? v : MASK;
  }
  return out;
}

/** An object key that is itself a credential is replaced (unique per object), with its value. */
function safeKey(k: string, out: Record<string, unknown>, knownSecrets: readonly string[]): string {
  const base = scrubText(k, knownSecrets) === k ? k : MASK;
  if (!(base in out)) return base;
  // Never overwrite an entry already written (a masked key, or a literal "[redacted]" key).
  let n = 2;
  while (`${base}${n}` in out) n++;
  return `${base}${n}`;
}

/** Payload key names that usually hold a credential. */
const SECRET_KEY = /token|secret|key|passw|pwd|auth|signature|credential|cookie|session/i;

export function redactPayload(value: unknown, knownSecrets: readonly string[] = [], depth = 0): unknown {
  if (depth > 20) return MASK;
  if (typeof value === 'string') return scrubText(value, knownSecrets);
  if (Array.isArray(value)) return value.map((v) => redactPayload(v, knownSecrets, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const key = safeKey(k, out, knownSecrets);
      if (key !== k || (SECRET_KEY.test(k) && !(typeof v === 'string' && isOnlyVariableRefs(v)))) out[key] = MASK;
      else out[key] = redactPayload(v, knownSecrets, depth + 1);
    }
    return out;
  }
  return value;
}

/**
 * Walk any result shape. `url` and `*_url` keys are treated as URLs, `headers` as headers,
 * `payload` as a payload; every other string is scrubbed. Runs on EVERY tool result.
 */
export function redactDeep(value: unknown, knownSecrets: readonly string[] = [], depth = 0): unknown {
  if (depth > 30) return MASK;
  if (typeof value === 'string') return scrubText(value, knownSecrets);
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, knownSecrets, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [raw, v] of Object.entries(value as Record<string, unknown>)) {
      const k = safeKey(raw, out, knownSecrets);
      if (k !== raw) out[k] = MASK;
      else if ((k === 'url' || k.endsWith('_url')) && typeof v === 'string') out[k] = redactUrl(v, knownSecrets);
      else if (k === 'headers' && v && typeof v === 'object' && !Array.isArray(v)) out[k] = redactHeaders(v, knownSecrets);
      else if (k === 'payload') out[k] = redactPayload(v, knownSecrets);
      else out[k] = redactDeep(v, knownSecrets, depth + 1);
    }
    return out;
  }
  return value;
}

type JobLike = { url?: unknown; headers?: unknown; payload?: unknown; steps?: unknown };

function stepsOf(job: JobLike): { url?: unknown; payload?: unknown }[] {
  return Array.isArray(job.steps) ? (job.steps as { url?: unknown; payload?: unknown }[]).filter((x) => x && typeof x === 'object') : [];
}

/**
 * Every raw value of a job that the redactor would hide: used to scrub the same values out of
 * that job's response bodies and error texts. Note: the API never returns a sequence's step URLs
 * or payloads, so their values cannot be known here (the tools treat sequences as locked). Every scalar under a secret-looking key counts,
 * at any depth and of any type, matching what `redactPayload` masks.
 */
export function jobSecretValues(job: JobLike): string[] {
  const found = new Set<string>();
  const headers = job.headers && typeof job.headers === 'object' ? (job.headers as Record<string, unknown>) : {};
  for (const [name, value] of Object.entries(headers)) {
    const v = typeof value === 'string' ? value : JSON.stringify(value);
    if (isOnlyVariableRefs(v)) continue;
    if (PLAIN_HEADERS.has(name.toLowerCase()) && scrubText(v) === v) continue;
    found.add(v);
    const word = v.match(/^(?:Bearer|Basic|Token)\s+(.+)$/i);
    if (word) found.add(word[1]);
  }
  const walk = (v: unknown, underSecret: boolean, depth: number): void => {
    if (depth > 20 || v === null || v === undefined) return;
    if (typeof v === 'string') {
      if ((underSecret && !isOnlyVariableRefs(v)) || scrubText(v) !== v) found.add(v);
      return;
    }
    if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') {
      if (underSecret) found.add(String(v));
      return;
    }
    if (Array.isArray(v)) for (const x of v) walk(x, underSecret, depth + 1);
    else if (typeof v === 'object') {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (scrubText(k) !== k) found.add(k);
        walk(x, underSecret || SECRET_KEY.test(k), depth + 1);
      }
    }
  };
  const urls = [job.url, ...stepsOf(job).map((s) => s.url)];
  walk(job.payload, false, 0);
  for (const s of stepsOf(job)) walk(s.payload, false, 0);
  for (const raw of urls) {
    if (typeof raw !== 'string') continue;
    try {
      const u = new URL(raw);
      if (u.username) found.add(decodeURIComponentSafe(u.username));
      if (u.password) found.add(decodeURIComponentSafe(u.password));
      for (const v of u.searchParams.values()) found.add(v);
    } catch {
      /* not a URL: nothing to add */
    }
  }
  return [...found].filter((s) => s.length >= 6);
}

/** The URL as the redactor would print it if nothing were secret (for comparison). */
function normalUrl(raw: string): string {
  try {
    return new URL(raw).href;
  } catch {
    return raw;
  }
}

/**
 * True when a job holds anything the redactor would hide. Derived from the
 * redactor itself, so the URL lock and what the AI sees can never disagree.
 */
export function jobHoldsCredentials(job: JobLike): boolean {
  const parts = [{ url: job.url, payload: job.payload }, ...stepsOf(job)];
  if (JSON.stringify([job.url ?? '', job.headers ?? {}, job.payload ?? {}, job.steps ?? []]).includes('{{')) return true;
  const headers = job.headers && typeof job.headers === 'object' ? (job.headers as Record<string, unknown>) : {};
  if (JSON.stringify(redactHeaders(headers)) !== JSON.stringify(headers)) return true;
  for (const p of parts) {
    if (typeof p.url === 'string' && redactUrl(p.url) !== normalUrl(p.url)) return true;
    if (p.payload !== undefined && JSON.stringify(redactPayload(p.payload)) !== JSON.stringify(p.payload)) return true;
  }
  return jobSecretValues(job).length > 0;
}

/** Cut customer or remote text for the `_untrusted` envelope. */
export function cut(text: unknown, max: number): string | null {
  if (text === null || text === undefined) return null;
  const s = typeof text === 'string' ? text : JSON.stringify(text);
  return s.length > max ? `${s.slice(0, max)}...[cut]` : s;
}
