/**
 * @module client
 * @description HTTP transport + the top-level Netsware client.
 */

import type { NetswareOptions } from './types.js';
import { HoursClient } from './hours.js';
import { JobsClient } from './jobs.js';
import { GroupsClient } from './groups.js';
import { VariablesClient } from './variables.js';
import { RunsClient, MetricsClient } from './monitoring.js';
import { WebhooksClient } from './webhooks.js';
import { UsageClient } from './usage.js';

const DEFAULT_BASE_URL = 'https://app.netsware.com';

export const SDK_VERSION = '2.5.0';

/** Error thrown when the API returns a non-2xx response. */
export class NetswareError extends Error {
  /** Seconds to wait before trying again, from the `Retry-After` header (429/503), else `null`. */
  public retryAfter: number | null;
  /** The API's full JSON error body (`error`, `message`, `fields`, `docs`, `help`, `usage`, ...). */
  public body: Record<string, unknown>;
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    extra: { retryAfter?: number | null; body?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'NetswareError';
    this.retryAfter = extra.retryAfter ?? null;
    this.body = extra.body ?? {};
  }
}

/**
 * One path segment (an id or a name), encoded so it can never change the request path: `../x`,
 * `a/b` and `?q=1` stay inside the one segment. Empty, `.` and `..` are refused before any request.
 */
export function pathSegment(value: string): string {
  const v = String(value ?? '');
  if (v === '' || v === '.' || v === '..') throw new TypeError(`Netsware: invalid id "${v}"`);
  return encodeURIComponent(v);
}

/** Parse a `Retry-After` header: delay-seconds or an HTTP date. `null` when absent or unreadable. */
function parseRetryAfter(h: string | null): number | null {
  if (!h) return null;
  if (/^\d+$/.test(h.trim())) return Number(h.trim());
  if (!/[a-z]/i.test(h)) return null; // only an HTTP date has letters; never guess from "5.5" or "-1"
  const at = Date.parse(h);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

/** Options for a scoped client from `client.withOptions(...)`. */
export interface RequestOptions {
  /** Cancels the request(s) when aborted. */
  signal?: AbortSignal;
  /** Timeout in ms for each request made with this scoped client. */
  timeoutMs?: number;
  /** A fetch implementation for this scoped client (for example one that records requests). */
  fetch?: typeof fetch;
}

function checkTimeout(ms: number): void {
  if (!Number.isFinite(ms) || ms <= 0) throw new Error('Netsware: timeoutMs must be a positive number of milliseconds');
}

/** Internal HTTP helper — attaches the API key and parses JSON envelopes. */
export class Http {
  constructor(
    private apiKey: string,
    private baseUrl: string,
    private timeoutMs: number,
    private userAgent: string,
    private signal?: AbortSignal,
    private fetchImpl?: typeof fetch,
  ) {}

  /** A copy of this transport with a different timeout and/or cancellation signal. */
  scoped(opts: RequestOptions): Http {
    if (opts.timeoutMs !== undefined) checkTimeout(opts.timeoutMs);
    if (opts.fetch !== undefined && typeof opts.fetch !== 'function') throw new TypeError('Netsware: fetch must be a function');
    return new Http(this.apiKey, this.baseUrl, opts.timeoutMs ?? this.timeoutMs, this.userAgent, opts.signal ?? this.signal, opts.fetch ?? this.fetchImpl);
  }

  async request<T>(
    method: string,
    path: string,
    opts: { query?: Record<string, string | number | undefined>; body?: unknown } = {},
  ): Promise<T> {
    const url = new URL(this.baseUrl.replace(/\/$/, '') + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException('The request timed out', 'TimeoutError')), this.timeoutMs);
    const outer = this.signal;
    const onAbort = () => controller.abort();
    if (outer) {
      if (outer.aborted) controller.abort();
      else outer.addEventListener('abort', onAbort, { once: true });
    }
    try {
      let res: Response;
      try {
        // The global fetch is read at call time, so a replaced global (tests, polyfills) is used.
        res = await (this.fetchImpl ?? fetch)(url.toString(), {
        method,
        headers: {
          'X-API-Key': this.apiKey,
          'Content-Type': 'application/json',
          'User-Agent': this.userAgent,
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
        // The API never redirects. Refusing redirects means the API key is never re-sent to
        // another address, whatever answers in front of the API.
        redirect: 'error',
        });
      } catch (err) {
        const cause = (err as { cause?: { message?: unknown } })?.cause;
        if (err instanceof TypeError && /redirect/i.test(String(cause?.message ?? ''))) {
          throw new NetswareError(0, 'redirect_refused', 'The API address answered with a redirect, which the client never follows. Check baseUrl.');
        }
        throw err;
      }
      // A custom fetch that does not honour redirect:'error' must still never hand back a
      // redirect as if it were the API's answer.
      if (res.redirected || (res.status >= 300 && res.status < 400)) {
        throw new NetswareError(0, 'redirect_refused', 'The API address answered with a redirect, which the client never follows. Check baseUrl.');
      }
      const text = await res.text();
      let data;
      try {
        data = text ? JSON.parse(text) : {};
      } catch (err) {
        // An error page from a proxy in front of the API is not JSON. It must still be reported
        // as a NetswareError with the real HTTP status, never as a SyntaxError.
        if (res.ok) throw err;
        data = {};
      }
      if (!res.ok) {
        const body = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
        throw new NetswareError(
          res.status,
          (typeof body.error === 'string' && body.error) || 'request_failed',
          (typeof body.message === 'string' && body.message) || `Request failed with status ${res.status}`,
          body.fields,
          { retryAfter: parseRetryAfter(res.headers.get('retry-after')), body },
        );
      }
      return data as T;
    } finally {
      clearTimeout(timer);
      if (outer) outer.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * The Netsware API client.
 *
 * ```ts
 * const client = new Netsware('nw_live_xxx');
 * const status = await client.hours.check({ timezone: 'Asia/Kolkata', country: 'IN' });
 * ```
 */
export class Netsware {
  readonly hours: HoursClient;
  readonly jobs: JobsClient;
  readonly groups: GroupsClient;
  readonly variables: VariablesClient;
  readonly runs: RunsClient;
  readonly metrics: MetricsClient;
  readonly webhooks: WebhooksClient;
  readonly usage: UsageClient;

  private readonly http: Http;

  constructor(apiKey: string, options: NetswareOptions = {}) {
    if (!apiKey) throw new Error('Netsware: an API key is required');
    const suffix = options.userAgentSuffix;
    if (suffix !== undefined && !/^[\x21-\x7e][\x20-\x7e]{0,99}$/.test(suffix)) {
      throw new Error('Netsware: userAgentSuffix must be 1 to 100 printable ASCII characters');
    }
    if (options.timeoutMs !== undefined) checkTimeout(options.timeoutMs);
    if (options.fetch !== undefined && typeof options.fetch !== 'function') throw new TypeError('Netsware: fetch must be a function');
    const http = new Http(
      apiKey,
      options.baseUrl ?? DEFAULT_BASE_URL,
      options.timeoutMs ?? 30000,
      `netsware-sdk-js/${SDK_VERSION}${suffix ? ` ${suffix}` : ''}`,
      undefined,
      options.fetch,
    );
    this.http = http;
    this.hours = new HoursClient(http);
    this.jobs = new JobsClient(http);
    this.groups = new GroupsClient(http);
    this.variables = new VariablesClient(http);
    this.runs = new RunsClient(http);
    this.metrics = new MetricsClient(http);
    this.webhooks = new WebhooksClient(http);
    this.usage = new UsageClient(http);
  }

  /**
   * A client for one or more calls with their own timeout and/or cancellation:
   * `await client.withOptions({ signal, timeoutMs: 5000 }).jobs.get(id)`.
   */
  withOptions(opts: RequestOptions): Netsware {
    const http = this.http.scoped(opts);
    const scoped = Object.create(Netsware.prototype) as Netsware;
    Object.assign(scoped, {
      http,
      hours: new HoursClient(http),
      jobs: new JobsClient(http),
      groups: new GroupsClient(http),
      variables: new VariablesClient(http),
      runs: new RunsClient(http),
      metrics: new MetricsClient(http),
      webhooks: new WebhooksClient(http),
      usage: new UsageClient(http),
    });
    return scoped;
  }
}
