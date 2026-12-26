/**
 * @module jobs
 * @description Scheduled Jobs API methods.
 */

import { pathSegment, type Http } from './client.js';
import type {
  Job,
  JobCommonInput,
  JobStep,
  JobLog,
  OverdueSteps,
  Pagination,
  ScheduleJobInput,
  RecurringJobInput,
  SequenceJobInput,
  UpdateJobInput,
} from './types.js';

/** The API body fields every job type shares (camelCase input -> snake_case body). */
function commonBody(input: JobCommonInput): Record<string, unknown> {
  return {
    name: input.name,
    method: input.method,
    headers: input.headers,
    retry: input.retry,
    timeout_seconds: input.timeoutSeconds,
    success_codes: input.successCodes,
    business_hours_schedule_id: input.businessHoursScheduleId,
    business_hours_schedule_ids: input.businessHoursScheduleIds,
    business_hours_match: input.businessHoursMatch,
    group_id: input.groupId,
    notify_channel_ids: input.notifyChannelIds,
    success_match: input.successMatch,
    success_match_mode: input.successMatchMode,
  };
}

export class JobsClient {
  constructor(private http: Http) {}

  /** Schedule a one-time job. */
  async schedule(input: ScheduleJobInput): Promise<Job> {
    return this.http.request('POST', '/v1/jobs', {
      body: {
        type: 'once',
        ...commonBody(input),
        url: input.url,
        run_at: input.runAt,
        timezone: input.timezone,
        timezones: input.timezones,
        payload: input.payload,
        paused: input.paused,
      },
    });
  }

  /** Schedule a recurring (cron) job. */
  async recurring(input: RecurringJobInput): Promise<Job> {
    return this.http.request('POST', '/v1/jobs', {
      body: {
        type: 'recurring',
        ...commonBody(input),
        url: input.url,
        cron: input.cron,
        timezone: input.timezone,
        timezones: input.timezones,
        payload: input.payload,
        timing_mode: input.timingMode,
        jitter_seconds: input.jitterSeconds,
        paused: input.paused,
      },
    });
  }

  /** Schedule a multi-step sequence job. */
  async sequence(input: SequenceJobInput): Promise<Job> {
    return this.http.request('POST', '/v1/jobs', {
      body: {
        type: 'sequence',
        ...commonBody(input),
        timezone: input.timezone,
        steps: input.steps.map((s) => ({
          delay: s.delay,
          delay_unit: s.delayUnit,
          url: s.url,
          payload: s.payload,
        })),
      },
    });
  }

  /** List jobs, optionally filtered + paginated. */
  async list(
    filters: { status?: string; type?: string; group?: string; search?: string; page?: number; limit?: number } = {},
  ): Promise<{ jobs: Job[]; page: number; limit: number; total: number; has_more: boolean; next_page: number | null }> {
    return this.http.request('GET', '/v1/jobs', { query: filters });
  }

  /** Fetch a single job. */
  async get(id: string): Promise<Job> {
    return this.http.request('GET', `/v1/jobs/${pathSegment(id)}`);
  }

  /** Update a job in place (its `type` is immutable). */
  async update(id: string, input: UpdateJobInput): Promise<Job> {
    return this.http.request('PUT', `/v1/jobs/${pathSegment(id)}`, {
      body: {
        name: input.name,
        url: input.url,
        method: input.method,
        timezone: input.timezone,
        run_at: input.runAt,
        cron: input.cron,
        payload: input.payload,
        headers: input.headers,
        retry: input.retry,
        timeout_seconds: input.timeoutSeconds,
        success_codes: input.successCodes,
        business_hours_schedule_id: input.businessHoursScheduleId,
        business_hours_schedule_ids: input.businessHoursScheduleIds,
        business_hours_match: input.businessHoursMatch,
        timing_mode: input.timingMode,
        jitter_seconds: input.jitterSeconds,
        group_id: input.groupId,
        notify_channel_ids: input.notifyChannelIds,
        success_match: input.successMatch,
        success_match_mode: input.successMatchMode,
      },
    });
  }

  /** Aggregate stats for the API key's jobs. */
  async stats(): Promise<Record<string, unknown>> {
    return this.http.request('GET', '/v1/jobs/stats');
  }

  /**
   * Execution logs for a job (newest first), paginated. Returns a flat
   * `{ logs, pagination }` — `logs` is always an array. Optionally filter by
   * outcome (`success | failed | timeout`); the window is clamped to your plan
   * retention. Rows carry retry detail (`attempt_number` / `max_attempts`).
   */
  async logs(
    id: string,
    opts: { page?: number; limit?: number; status?: 'success' | 'failed' | 'timeout' } = {},
  ): Promise<{ logs: JobLog[]; pagination: Pagination }> {
    return this.http.request('GET', `/v1/jobs/${pathSegment(id)}/logs`, {
      query: { page: opts.page, limit: opts.limit, status: opts.status },
    });
  }

  /**
   * One run in detail, with every attempt (status, http_status, error, timing). `runId` is the
   * run UUID from the logs. 404 if the run is older than your plan's history window.
   */
  async run(id: string, runId: string): Promise<Record<string, unknown>> {
    return this.http.request('GET', `/v1/jobs/${pathSegment(id)}/runs/${pathSegment(runId)}`);
  }

  async cancel(id: string): Promise<Job> {
    return this.http.request('DELETE', `/v1/jobs/${pathSegment(id)}`);
  }
  async pause(id: string): Promise<Job> {
    return this.http.request('PUT', `/v1/jobs/${pathSegment(id)}/pause`);
  }
  async resume(id: string): Promise<Job> {
    return this.http.request('PUT', `/v1/jobs/${pathSegment(id)}/resume`);
  }
  async retry(id: string): Promise<Job> {
    return this.http.request('POST', `/v1/jobs/${pathSegment(id)}/retry`);
  }
  /**
   * A manual test run: runs once immediately and returns the result. Uses the separate test-run
   * allowance, not the job execution allowance. Not for sequences (use `retry`).
   */
  async trigger(id: string): Promise<{ triggered: boolean; success: boolean }> {
    return this.http.request('POST', `/v1/jobs/${pathSegment(id)}/trigger`);
  }
  /**
   * Run a one-time job held at the monthly job limit (`held_reason` `"job_limit_reached"`) as a
   * REAL run, as soon as possible. It uses the job execution allowance and follows the job's
   * business hours, retries and alerts. Not a test (use `trigger` for that). Errors: 429
   * `execution_limit_reached` while the allowance is still used up (the job stays held); 422
   * `invalid_state` for a job that is not held.
   */
  async runNow(id: string): Promise<Job> {
    return this.http.request('POST', `/v1/jobs/${pathSegment(id)}/run-now`);
  }
  /**
   * Continue a sequence held at the monthly job limit (or a disabled sequence with overdue steps).
   * A held sequence never continues on its own. `overdueSteps` decides what happens to the steps
   * whose time has passed (see `OverdueSteps`); completed steps are never sent again. Errors: 429
   * `execution_limit_reached` for `send_now` or `shift` while the allowance is used up (`skip`
   * still works); 422 `invalid_state` when the sequence is not waiting for this decision.
   */
  async continueSequence(id: string, overdueSteps: OverdueSteps): Promise<Job & { steps: JobStep[] }> {
    return this.http.request('POST', `/v1/jobs/${pathSegment(id)}/continue`, { body: { overdue_steps: overdueSteps } });
  }
}
