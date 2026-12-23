/**
 * @module variables
 * @description Variables API methods.
 *
 * Secret values are WRITE-ONLY: you can set a secret, but `list()` always returns
 * `value: null` for it — the plaintext never leaves the platform.
 */

import { pathSegment, type Http } from './client.js';
import type { Variable, SetVariableInput } from './types.js';

export class VariablesClient {
  constructor(private http: Http) {}

  /** List variables (global, or scoped to a group). Secret values come back as `null`. */
  async list(opts: { groupId?: string } = {}): Promise<{ variables: Variable[] }> {
    return this.http.request('GET', '/v1/variables', { query: { group_id: opts.groupId } });
  }

  /** Create or update a variable by name (per group). Returns `{ name, saved }`. */
  async set(input: SetVariableInput): Promise<{ name: string; saved: boolean }> {
    return this.http.request('PUT', '/v1/variables', {
      body: {
        name: input.name,
        value: input.value,
        is_secret: input.isSecret,
        group_id: input.groupId,
      },
    });
  }

  /** Delete a variable by name (optionally within a group). */
  async delete(name: string, opts: { groupId?: string } = {}): Promise<{ ok?: boolean; deleted?: boolean }> {
    return this.http.request('DELETE', `/v1/variables/${pathSegment(name)}`, {
      query: { group_id: opts.groupId },
    });
  }
}
