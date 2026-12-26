/**
 * @module types
 * @description Public TypeScript types for the Netsware SDK.
 */

export interface NetswareOptions {
  /** API base URL. Defaults to `https://app.netsware.com`. */
  baseUrl?: string;
  /** Per-request timeout in ms. Defaults to 30000. */
  timeoutMs?: number;
  /** Appended to the User-Agent, e.g. `my-app/1.2.0` (1 to 100 printable ASCII characters). */
  userAgentSuffix?: string;
  /**
   * A fetch implementation to use instead of the global `fetch`. It must pass `init.redirect`
   * and `init.signal` through unchanged: the client asks for redirects to be refused and relies
   * on the signal for timeouts and cancellation.
   */
  fetch?: typeof fetch;
}

/* ── Business Hours ─────────────────────────────────────────────────────── */

/** Three-letter weekday codes used by schedules + the check endpoint. */
export type Weekday = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';

export interface CheckParams {
  timezone: string;
  /** ISO 3166-1 alpha-2 country — required. */
  country: string;
  timestamp?: string;
  /** Override the default 09:00 open time (`HH:MM`). */
  openTime?: string;
  /** Override the default 18:00 close time (`HH:MM`). */
  closeTime?: string;
  /** Working days; defaults to MON–FRI. */
  days?: Weekday[];
  /** State/region code for regional holidays. */
  region?: string;
}

export interface CheckResult {
  isOpen: boolean;
  reason: string;
  holidayName: string | null;
  nextOpen: { utc?: string; local?: string; day?: string } | null;
  raw: Record<string, unknown>;
}

export interface CreateScheduleInput {
  name: string;
  timezone?: string;
  /** State/region code for regional holiday calendars. */
  region?: string;
  /** One form, many zones: creates one schedule per timezone. */
  timezones?: string[];
  /** ISO 3166-1 alpha-2 country (sent as `country_code`). */
  country?: string;
  respectHolidays?: boolean;
  /** Working days, e.g. `['MON','TUE','WED','THU','FRI']`. */
  days: Weekday[];
  /** Open time, `HH:MM`. */
  openTime: string;
  /** Close time, `HH:MM` (earlier than `openTime` = overnight shift). */
  closeTime: string;
  /**
   * State mode (create only): one schedule per state/region, each with that region's timezone
   * unless you give one. Cannot be combined with `timezones` or `region`.
   */
  regions?: { code: string; timezone?: string }[];
}

/** Filters for `hours.listSchedules`. */
export interface ListSchedulesFilters {
  /** `active`, `disabled` or `deleted`. Default: every schedule that is not deleted. */
  status?: 'active' | 'disabled' | 'deleted';
  /** ISO 3166-1 alpha-2 country. */
  country?: string;
  page?: number;
  /** 1 to 100, default 25. */
  limit?: number;
}

/* ── Scheduled Jobs ─────────────────────────────────────────────────────── */

export interface RetryConfig {
  /** Number of RETRIES after the first try (0..10, plan-limited). `3` = up to 4 tries in total. */
  attempts?: number;
  backoff?: 'exponential' | 'fixed';
  /** Flat (fixed) / starting (exponential) delay between retries, seconds (60..1800). */
  base_seconds?: number;
  /**
   * Our exponential backoff cap, seconds (300..7200). Ignored for fixed backoff. When your URL
   * answers 429 or 503 with `Retry-After`, the next try waits at least that long (up to 6 hours).
   */
  max_seconds?: number;
  /**
   * Which failures are retried. `any_failure` (default): every failure. `temporary_errors`: only
   * timeouts, connection failures and HTTP 408, 425, 429 and 5xx; any other failure ends the job.
   */
  on?: 'any_failure' | 'temporary_errors';
}

/** `string & {}` keeps any string valid (as before 2.4.0) while editors still suggest the methods. */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | (string & {});

/** Settings every job type accepts. */
export interface JobCommonInput {
  name?: string;
  /** HTTP method of the call. Default `POST`. */
  method?: HttpMethod;
  /** Request headers. A sequence sends the same headers on every step. */
  headers?: Record<string, string>;
  retry?: RetryConfig;
  /** Seconds to wait for your URL to answer, 1 to 300. Default 30. */
  timeoutSeconds?: number;
  /** HTTP status codes counted as success. Default `[200, 201, 202, 204]`. */
  successCodes?: number[];
  /** Legacy single business-hours link (alias of a 1-element set). */
  businessHoursScheduleId?: string;
  /** Business-hours schedules to gate on, combined by `businessHoursMatch`. */
  businessHoursScheduleIds?: string[];
  /** How to combine multiple schedules: `any` (union) or `all` (intersection). */
  businessHoursMatch?: 'any' | 'all';
  /** Put the job in a group (`grp_...`). */
  groupId?: string;
  /** Alert channels (`nch_...`) told when the job fails. */
  notifyChannelIds?: string[];
  /** Text the response body must (or must not) contain for a run to count as a success, up to 500 characters. */
  successMatch?: string;
  /** How `successMatch` is applied. Default `contains`. */
  successMatchMode?: 'contains' | 'not_contains' | 'regex';
}

export interface ScheduleJobInput extends JobCommonInput {
  url: string;
  runAt: string;
  timezone?: string;
  /** One form, many zones: creates one job per timezone. */
  timezones?: string[];
  payload?: Record<string, unknown>;
  /**
   * `true` creates the job paused (status `paused`): it does not run until you resume it.
   * The reply's `status` is `paused` when it worked; check it if you point `baseUrl` at another server.
   */
  paused?: boolean;
}

export interface RecurringJobInput extends JobCommonInput {
  url: string;
  cron: string;
  timezone?: string;
  /** One form, many zones: creates one job per timezone. */
  timezones?: string[];
  payload?: Record<string, unknown>;
  /**
   * Accepted but not used: a recurring job is not retried within a run. A failed run sends its
   * failure alert and the job runs again at its next scheduled time.
   */
  retry?: RetryConfig;
  /** `exact` (default) or `jitter`: each run starts at a random moment up to `jitterSeconds` after its time. */
  timingMode?: 'exact' | 'jitter';
  /** 1 to 3600. Required when `timingMode` is `jitter`. */
  jitterSeconds?: number;
  /**
   * `true` creates the job paused (status `paused`): it does not run until you resume it.
   * The reply's `status` is `paused` when it worked; check it if you point `baseUrl` at another server.
   */
  paused?: boolean;
}

export interface SequenceStepInput {
  delay: number;
  delayUnit: 'minutes' | 'hours' | 'days';
  url: string;
  payload?: Record<string, unknown>;
}

export interface SequenceJobInput extends JobCommonInput {
  timezone: string;
  steps: SequenceStepInput[];
}

export interface Job {
  id: string;
  name: string | null;
  type: 'once' | 'recurring' | 'sequence';
  status: string;
  url: string;
  timezone: string;
  run_at: string | null;
  run_at_utc: string | null;
  cron: string | null;
  /**
   * The next eligible run (UTC). Business hours, holidays and other execution conditions still
   * apply. For a sequence: its first waiting step. `null` for a held job (see `held_reason`).
   */
  next_run_at: string | null;
  /** `next_run_at` in the job's own timezone (no offset). */
  next_run_at_local: string | null;
  last_run_at: string | null;
  /**
   * `"job_limit_reached"`: held at the monthly job limit and will not run on its own.
   * A one-time job: set a new `runAt` with `jobs.update` or use `jobs.runNow`.
   * A sequence (the whole sequence is held): use `jobs.continueSequence`. Otherwise `null`.
   */
  held_reason: 'job_limit_reached' | null;
  /**
   * `"job_limit_reached"` on a recurring job while the monthly job run allowance prevents its
   * runs. It continues on its own; `next_run_at` is its first scheduled run after the monthly
   * reset (runs skipped during the limit are not made up later). Otherwise `null`.
   */
  limit_reason: 'job_limit_reached' | null;
  /** Which failures are retried (see `RetryConfig.on`). */
  retry_on?: 'any_failure' | 'temporary_errors';
  /** Sequences only, on `jobs.get` and `jobs.continueSequence`: every step. */
  steps?: JobStep[];
  [key: string]: unknown;
}

/** One step of a sequence. */
export interface JobStep {
  step_number: number;
  /** The original planned time. Never changed. */
  planned_at: string | null;
  /** The current intended execution time. */
  run_at: string | null;
  status: 'scheduled' | 'held' | 'completed' | 'failed' | 'cancelled' | 'skipped';
  /** Only after a successful completion. */
  completed_at: string | null;
}

/**
 * What happens to the overdue steps of a held sequence (`jobs.continueSequence`):
 * - `send_now`: send them now, one at a time in their original order; later steps keep their times.
 * - `shift`: move all remaining steps to start now, keeping their original spacing.
 * - `skip`: mark them skipped (nothing is sent, no job run is used); later steps keep their times.
 */
export type OverdueSteps = 'send_now' | 'shift' | 'skip';

export interface JobLog {
  id: string;
  attempt: number;
  status: string;
  http_status: number | null;
  duration_ms: number | null;
  executed_at: string;
  [key: string]: unknown;
}

/** Pagination envelope returned alongside a page of results (e.g. `jobs.logs`). */
export interface Pagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

/** Fields updatable via `jobs.update(id, ...)`. The job `type` is immutable. */
export interface UpdateJobInput {
  name?: string | null;
  url?: string;
  method?: HttpMethod;
  timezone?: string;
  runAt?: string;
  cron?: string;
  payload?: Record<string, unknown>;
  headers?: Record<string, string>;
  retry?: RetryConfig;
  timeoutSeconds?: number;
  successCodes?: number[];
  businessHoursScheduleId?: string | null;
  businessHoursScheduleIds?: string[] | null;
  businessHoursMatch?: 'any' | 'all';
  /** Recurring jobs: `exact` or `jitter` (with `jitterSeconds`). */
  timingMode?: 'exact' | 'jitter';
  jitterSeconds?: number;
  /** `null` takes the job out of its group. */
  groupId?: string | null;
  /** `null` removes every alert channel. */
  notifyChannelIds?: string[] | null;
  /** `null` removes the body check. */
  successMatch?: string | null;
  successMatchMode?: 'contains' | 'not_contains' | 'regex';
}

/* ── Groups ─────────────────────────────────────────────────────────────── */

export interface Group {
  id: string;
  name: string;
  job_count: number;
  created_at: string;
  [key: string]: unknown;
}

/* ── Variables ──────────────────────────────────────────────────────────── */

export interface Variable {
  name: string;
  /** `null` for secret variables — secret values are write-only and never returned. */
  value: string | null;
  is_secret: boolean;
  group_id: string | null;
  [key: string]: unknown;
}

export interface SetVariableInput {
  name: string;
  /** The value to store. For a secret it is sealed at rest and cannot be read back. */
  value: string;
  /** Seal the value at rest (write-only thereafter). Defaults to false. */
  isSecret?: boolean;
  /** Scope the variable to a group (optional). */
  groupId?: string;
}

/* ── Runs & Metrics ─────────────────────────────────────────────────────── */

/** One entry in the account-wide failed/deferred feed (`GET /v1/runs`). */
export interface Run {
  run_id: string | null;
  job_id: string;
  job_name: string | null;
  status: string;
  http_status: number | null;
  error: string | null;
  occurred_at: string;
}

/** Cursor-style pagination for the runs feed (no `total` by design). */
export interface CursorPagination {
  page: number;
  limit: number;
  has_next: boolean;
  has_prev: boolean;
  next_page: number | null;
}

export interface RunBreakdown {
  success: number;
  failed: number;
  timeout: number;
  deferred: number;
}

export interface MetricsPoint {
  date: string;
  api_calls: number;
  job_executions: number;
  webhook_deliveries: number;
  runs: RunBreakdown;
}

export interface Metrics {
  window: string;
  from: string;
  to: string;
  totals: {
    api_calls: number;
    job_executions: number;
    webhook_deliveries: number;
    runs: RunBreakdown;
  };
  series: MetricsPoint[];
  current: { active_jobs: number; active_schedules: number };
}

/* ── Webhooks ───────────────────────────────────────────────────────────── */

export type WebhookProduct = 'business_hours' | 'scheduled_jobs';

export interface RegisterWebhookInput {
  product: WebhookProduct;
  event: string;
  url: string;
}

export interface VerifyWebhookInput {
  /** Raw request body string (preferred) or the parsed object. */
  payload: string | Record<string, unknown>;
  /** The `X-Netsware-Signature` header value (`sha256=<hex>` or bare hex). */
  signature: string | undefined;
  /** The `X-Netsware-Timestamp` header value (unix seconds). */
  timestamp: string | number | undefined;
  /** Your webhook signing secret (`whsec_...`). */
  secret: string;
  /** Max age in seconds before a delivery is rejected as replayed. Default 300. */
  toleranceSeconds?: number;
}
