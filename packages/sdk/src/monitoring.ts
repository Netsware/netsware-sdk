/**
 * @module monitoring
 * @description Runs feed + metrics rollups — the reconciliation/monitoring path.
 *
 * Doctrine: webhooks push what happened in real time; these read authoritative
 * state. Reconcile a missed webhook with `runs.list({ status: 'failed' })` and
 * `metrics.get()`.
 */

import type { Http } from './client.js';
import type { Run, CursorPagination, Metrics } from './types.js';

export class RunsClient {
  constructor(private http: Http) {}

  /**
   * The account-wide failed/deferred feed ("what's broken everywhere?").
   * `status` is required (there is no success feed — use `jobs.logs(id, { status:'success' })`).
   * `since` defaults to 24h and is hard-capped at 7d. No `total` is returned.
   */
  async list(opts: {
    status: 'failed' | 'deferred';
    since?: '24h' | '48h' | '7d';
    job?: string;
    page?: number;
    limit?: number;
  }): Promise<{ data: Run[]; pagination: CursorPagination }> {
    return this.http.request('GET', '/v1/runs', {
      query: { status: opts.status, since: opts.since, job: opts.job, page: opts.page, limit: opts.limit },
    });
  }
}

export class MetricsClient {
  constructor(private http: Http) {}

  /**
   * Daily monitoring rollups for an external monitor/NOC. `window` defaults to
   * 30d and is clamped to your plan retention (7/30/60/90 days). The series is a
   * fixed small size (≤90 daily points).
   */
  async get(opts: { window?: '24h' | '48h' | '7d' | '30d' | '60d' | '90d' } = {}): Promise<Metrics> {
    return this.http.request('GET', '/v1/metrics', { query: { window: opts.window } });
  }
}
