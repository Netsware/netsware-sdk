/**
 * @module usage
 * @description Usage & limits API method.
 */

import type { Http } from './client.js';

export class UsageClient {
  constructor(private http: Http) {}

  /** Current month's metered usage + plan limits for the API key's account. */
  async get(): Promise<Record<string, unknown>> {
    return this.http.request('GET', '/v1/usage');
  }
}
