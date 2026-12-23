/**
 * @module hours
 * @description Business Hours API methods.
 */

import { pathSegment, type Http } from './client.js';
import type { CheckParams, CheckResult, CreateScheduleInput, ListSchedulesFilters } from './types.js';

export class HoursClient {
  constructor(private http: Http) {}

  /** Check whether a business is currently open. */
  async check(params: CheckParams): Promise<CheckResult> {
    const raw = await this.http.request<Record<string, unknown>>('GET', '/v1/hours/check', {
      query: {
        timezone: params.timezone,
        country: params.country,
        timestamp: params.timestamp,
        open_time: params.openTime,
        close_time: params.closeTime,
        days: params.days?.join(','),
        region: params.region,
      },
    });
    return {
      isOpen: Boolean(raw.open),
      reason: String(raw.reason ?? ''),
      holidayName: (raw.holiday_name as string) ?? null,
      nextOpen: (raw.next_open as CheckResult['nextOpen']) ?? null,
      raw,
    };
  }

  /** Map the camelCase input to the API's snake_case schedule body. */
  private scheduleBody(input: CreateScheduleInput): Record<string, unknown> {
    return {
      name: input.name,
      timezone: input.timezone,
      timezones: input.timezones,
      country_code: input.country,
      region: input.region,
      regions: input.regions,
      respect_holidays: input.respectHolidays ?? true,
      days: input.days,
      open_time: input.openTime,
      close_time: input.closeTime,
    };
  }

  /**
   * Create a custom business-hours schedule. A single `openTime`/`closeTime`
   * applies to all `days`; pass `timezones` to create one schedule per zone.
   */
  async createSchedule(input: CreateScheduleInput): Promise<Record<string, unknown>> {
    return this.http.request('POST', '/v1/hours/schedules', { body: this.scheduleBody(input) });
  }

  /** List the account's schedules, filtered and paginated (newest first). */
  async listSchedules(
    filters: ListSchedulesFilters = {},
  ): Promise<{ schedules: Record<string, unknown>[]; page: number; limit: number; total: number; has_more: boolean; next_page: number | null }> {
    return this.http.request('GET', '/v1/hours/schedules', {
      query: { status: filters.status, country: filters.country, page: filters.page, limit: filters.limit },
    });
  }

  /** Fetch a schedule's full detail. */
  async getSchedule(id: string): Promise<unknown> {
    return this.http.request('GET', `/v1/hours/schedules/${pathSegment(id)}`);
  }

  /** Check a saved schedule's current open/closed status. */
  async checkSchedule(id: string): Promise<Record<string, unknown>> {
    return this.http.request('GET', `/v1/hours/schedules/${pathSegment(id)}/check`);
  }

  /**
   * Update a schedule in place — keeps its id, so jobs pinned to it and webhook
   * subscriptions stay linked.
   */
  async updateSchedule(id: string, input: CreateScheduleInput): Promise<unknown> {
    return this.http.request('PUT', `/v1/hours/schedules/${pathSegment(id)}`, { body: this.scheduleBody(input) });
  }

  /** Delete a schedule (soft by default; `{ permanent: true }` hard-deletes). */
  async deleteSchedule(id: string, opts: { permanent?: boolean } = {}): Promise<unknown> {
    return this.http.request('DELETE', `/v1/hours/schedules/${pathSegment(id)}`, {
      query: { permanent: opts.permanent ? 'true' : undefined },
    });
  }

  /** Count the API key's schedules by state: `{ schedules: { total, active, disabled, deleted } }`. */
  async scheduleStats(): Promise<{ schedules: { total: number; active: number; disabled: number; deleted: number } }> {
    return this.http.request('GET', '/v1/hours/schedules/stats');
  }

  /**
   * Combine several schedules: is ANY (default) or are ALL of them open right now? Returns
   * `{ open, match, reason, next_transition, next_transition_to, contributing }`.
   */
  async resolveSchedules(ids: string[], opts: { match?: 'any' | 'all' } = {}): Promise<Record<string, unknown>> {
    return this.http.request('GET', '/v1/hours/schedules/resolve', {
      query: { schedule_ids: ids.join(','), match: opts.match },
    });
  }

  /** Turn a schedule on (`true`) or off (`false`) without changing its hours. */
  async setScheduleActive(id: string, isActive: boolean): Promise<Record<string, unknown>> {
    return this.http.request('PUT', `/v1/hours/schedules/${pathSegment(id)}/active`, { body: { is_active: isActive } });
  }

  /** Supported countries with their timezones and weekend days (0 = Sunday … 6 = Saturday). */
  async countries(): Promise<{ countries: { code: string; name: string; timezones: string[]; weekend?: number[] }[] }> {
    return this.http.request('GET', '/v1/hours/meta/countries');
  }

  /** States/regions of a country, for `region` and `regions[]`: `{ country, regions, region_timezones }`. */
  async regions(country: string): Promise<{ country: string; regions: Record<string, string>; region_timezones: Record<string, string> }> {
    return this.http.request('GET', '/v1/hours/meta/regions', { query: { country } });
  }

  /** List public holidays (pass `region` for state-level calendars; `type` to filter). */
  async holidays(country: string, year: number, region?: string, type?: string): Promise<unknown> {
    return this.http.request('GET', '/v1/hours/holidays', { query: { country, year, region, type } });
  }
}
