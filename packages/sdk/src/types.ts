/**
 * @module types
 * @description Public TypeScript types for the Netsware SDK.
 */

export interface NetswareOptions {
  /** API base URL. Defaults to `https://app.netsware.com`. */
  baseUrl?: string;
  /** Per-request timeout in ms. Defaults to 30000. */
  timeoutMs?: number;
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
}

/* ── Scheduled Jobs ─────────────────────────────────────────────────────── */

export interface RetryConfig {
  /** Number of RETRIES after the first try (0..10, plan-limited). `3` = up to 4 tries in total. */
  attempts?: number;
  backoff?: 'exponential' | 'fixed';
  /** Flat (fixed) / starting (exponential) delay between retries, seconds (60..1800). */
  base_seconds?: number;
  /** Exponential backoff cap, seconds (300..7200). Ignored for fixed backoff. */
  max_seconds?: number;
}

export interface ScheduleJobInput {
  name?: string;
  url: string;
  runAt: string;
  timezone?: string;
  /** One form, many zones: creates one job per timezone. */
  timezones?: string[];
  payload?: Record<string, unknown>;
  headers?: Record<string, string>;
  method?: string;
  retry?: RetryConfig;
  timeoutSeconds?: number;
  successCodes?: number[];
  /** Legacy single business-hours link (alias of a 1-element set). */
  businessHoursScheduleId?: string;
  /** Business-hours schedules to gate on, combined by `businessHoursMatch`. */
  businessHoursScheduleIds?: string[];
  /** How to combine multiple schedules: `any` (union) or `all` (intersection). */
  businessHoursMatch?: 'any' | 'all';
}

export interface RecurringJobInput {
  name?: string;
  url: string;
  cron: string;
  timezone?: string;
  /** One form, many zones: creates one job per timezone. */
  timezones?: string[];
  payload?: Record<string, unknown>;
  headers?: Record<string, string>;
  /**
   * Accepted but not used: a recurring job is not retried within a run. A failed run sends its
   * failure alert and the job runs again at its next scheduled time.
   */
  retry?: RetryConfig;
  /** Legacy single business-hours link (alias of a 1-element set). */
  businessHoursScheduleId?: string;
  /** Business-hours schedules to gate on, combined by `businessHoursMatch`. */
  businessHoursScheduleIds?: string[];
  /** How to combine multiple schedules: `any` (union) or `all` (intersection). */
  businessHoursMatch?: 'any' | 'all';
}

export interface SequenceStepInput {
  delay: number;
  delayUnit: 'minutes' | 'hours' | 'days';
  url: string;
  payload?: Record<string, unknown>;
}

export interface SequenceJobInput {
  name?: string;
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
  method?: string;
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
