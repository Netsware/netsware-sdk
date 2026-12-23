/**
 * @module groups
 * @description Job Groups API methods (folder-style organization).
 */

import { pathSegment, type Http } from './client.js';
import type { Group } from './types.js';

export interface GroupPage {
  groups: Group[];
  page: number;
  limit: number;
  total: number;
  has_more: boolean;
  next_page: number | null;
}

export class GroupsClient {
  constructor(private http: Http) {}

  /** List groups (paginated). */
  async list(opts: { page?: number; limit?: number } = {}): Promise<GroupPage> {
    return this.http.request('GET', '/v1/groups', { query: { page: opts.page, limit: opts.limit } });
  }

  /** Fetch a single group. */
  async get(id: string): Promise<Group> {
    return this.http.request('GET', `/v1/groups/${pathSegment(id)}`);
  }

  /** Create a group. */
  async create(name: string): Promise<Group> {
    return this.http.request('POST', '/v1/groups', { body: { name } });
  }

  /** Rename a group. */
  async rename(id: string, name: string): Promise<Group> {
    return this.http.request('PATCH', `/v1/groups/${pathSegment(id)}`, { body: { name } });
  }

  /** Delete a group (its jobs are ungrouped, not deleted). */
  async delete(id: string): Promise<{ ok: boolean }> {
    return this.http.request('DELETE', `/v1/groups/${pathSegment(id)}`);
  }
}
