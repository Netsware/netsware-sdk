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

/** Error thrown when the API returns a non-2xx response. */
export class NetswareError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'NetswareError';
  }
}

/** Internal HTTP helper — attaches the API key and parses JSON envelopes. */
export class Http {
  constructor(
    private apiKey: string,
    private baseUrl: string,
    private timeoutMs: number,
  ) {}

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
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url.toString(), {
        method,
        headers: {
          'X-API-Key': this.apiKey,
          'Content-Type': 'application/json',
          'User-Agent': 'netsware-sdk-js/2.3.2',
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
      });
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
        throw new NetswareError(
          res.status,
          (data && data.error) || 'request_failed',
          (data && data.message) || `Request failed with status ${res.status}`,
          data && data.fields,
        );
      }
      return data as T;
    } finally {
      clearTimeout(timer);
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

  constructor(apiKey: string, options: NetswareOptions = {}) {
    if (!apiKey) throw new Error('Netsware: an API key is required');
    const http = new Http(
      apiKey,
      options.baseUrl ?? DEFAULT_BASE_URL,
      options.timeoutMs ?? 30000,
    );
    this.hours = new HoursClient(http);
    this.jobs = new JobsClient(http);
    this.groups = new GroupsClient(http);
    this.variables = new VariablesClient(http);
    this.runs = new RunsClient(http);
    this.metrics = new MetricsClient(http);
    this.webhooks = new WebhooksClient(http);
    this.usage = new UsageClient(http);
  }
}
