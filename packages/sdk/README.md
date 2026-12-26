# netsware-sdk

Official TypeScript/JavaScript SDK for the **Netsware** platform: the Business
Hours API and the Scheduled Jobs API, plus a webhook signature verifier.

```bash
npm install netsware-sdk
```

## Quick start

```ts
import { Netsware } from 'netsware-sdk';

const client = new Netsware('nw_live_xxx');
// Optional settings: new Netsware('nw_live_xxx', { baseUrl: 'https://app.netsware.com', timeoutMs: 30000 })
```

## Business Hours

```ts
const status = await client.hours.check({ timezone: 'Asia/Kolkata', country: 'IN' });
status.isOpen;       // boolean
status.reason;       // 'open' | 'public_holiday' | 'after_hours' | ...
status.holidayName;  // string | null
status.nextOpen;     // { utc, local, day } | null

const schedule = await client.hours.createSchedule({
  name: 'My Office',
  timezone: 'Asia/Kolkata',
  country: 'IN',
  days: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
  openTime: '09:00',
  closeTime: '18:00', // earlier than openTime = an overnight shift
});

const holidays = await client.hours.holidays('IN', 2026);

await client.hours.scheduleStats();                           // { schedules: { total, active, disabled, deleted } }
await client.hours.resolveSchedules([schedule.id, otherId], { match: 'all' }); // open only if all are open
await client.hours.setScheduleActive(schedule.id, false);     // turn off without changing its hours
await client.hours.countries();                               // supported countries, timezones, weekends
await client.hours.regions('US');                             // state codes for region / regions[]
```

## Scheduled Jobs

```ts
const job = await client.jobs.schedule({
  name: 'Send reminder',
  url: 'https://example.com/webhook',
  runAt: '2026-07-01T09:00:00',
  timezone: 'Asia/Kolkata',
  payload: { userId: '123' },
  retry: { attempts: 3 },
});

const weekly = await client.jobs.recurring({
  name: 'Weekly report',
  url: 'https://example.com/webhook',
  cron: '0 9 * * MON',
  timezone: 'America/New_York',
});

// paused: true creates a one-time or recurring job paused; it runs only after jobs.resume(id)
const later = await client.jobs.recurring({
  url: 'https://example.com/webhook', cron: '0 9 * * MON-FRI', timezone: 'Europe/London', paused: true,
});

const onboarding = await client.jobs.sequence({
  name: 'User onboarding',
  timezone: 'Asia/Kolkata',
  steps: [
    { delay: 0, delayUnit: 'minutes', url: 'https://app.com/welcome' },
    { delay: 3, delayUnit: 'days', url: 'https://app.com/tips' },
  ],
});

await client.jobs.trigger(job.id);
await client.jobs.pause(weekly.id);
await client.jobs.resume(weekly.id);
await client.jobs.cancel(job.id);
const { logs, pagination } = await client.jobs.logs(job.id, { page: 1, limit: 25 });
if (logs[0]?.run_id) await client.jobs.run(job.id, logs[0].run_id); // one run with every attempt
```

### Jobs held at the monthly job limit

A one-time job or sequence that becomes due while your monthly job run allowance is exhausted
is held instead of running late. It will not run automatically, even after the allowance resets.
You must run a held one-time job with `runNow` or continue a held sequence with
`continueSequence`.

A recurring job keeps its schedule and resumes automatically after the allowance resets.

```ts
const held = await client.jobs.get(job.id);
if (held.held_reason === 'job_limit_reached') {
  if (held.type === 'sequence') {
    // Decide what happens to the overdue steps: 'send_now', 'shift' or 'skip'.
    const seq = await client.jobs.continueSequence(held.id, 'shift');
    console.log(seq.steps); // step_number, planned_at, run_at, status, completed_at
  } else {
    await client.jobs.runNow(held.id); // a real run that uses the job allowance
  }
}
```

## Webhooks

Register an endpoint and verify incoming deliveries:

```ts
import { Netsware, verifyWebhook } from 'netsware-sdk';

const { secret } = await client.webhooks.registerEndpoint({
  url: 'https://example.com/hooks',
  events: [{ product: 'scheduled_jobs', event: 'job.completed' }],
}); // one endpoint, many events; the secret is shown once, so store it

// In your webhook handler (Express shown; use the RAW body):
app.post('/hooks', express.raw({ type: 'application/json' }), (req, res) => {
  const ok = verifyWebhook({
    payload: req.body.toString('utf8'),
    signature: req.headers['x-netsware-signature'],
    timestamp: req.headers['x-netsware-timestamp'],
    secret: process.env.NETSWARE_WEBHOOK_SECRET,
  });
  if (!ok) return res.status(401).send('Invalid signature');
  const event = JSON.parse(req.body.toString('utf8'));
  // handle event…
  res.sendStatus(200);
});
```

The signature scheme is `HMAC-SHA256(secret, \`${timestamp}.${rawBody}\`)`, sent as
`X-Netsware-Signature: sha256=<hex>` with `X-Netsware-Timestamp`. `verifyWebhook`
also rejects deliveries older than 5 minutes (configurable via `toleranceSeconds`).

## Groups, variables, runs & metrics

```ts
// Organize jobs into groups
const g = await client.groups.create('Nightly');
await client.groups.rename(g.id, 'Nightly batch');

// Reusable values + secrets (secret values are WRITE-ONLY: list() returns value: null)
await client.variables.set({ name: 'API_BASE_URL', value: 'https://api.acme.io' });
await client.variables.set({ name: 'API_TOKEN', value: 't0ken', isSecret: true });

// What's broken everywhere? (status is required; success has no account-wide feed)
const failing = await client.runs.list({ status: 'failed', since: '24h' });

// Per-job history filtered by outcome (retention-clamped)
const errs = await client.jobs.logs(job.id, { status: 'failed' });

// Daily monitoring rollups for your own NOC/monitor (default 30d, plan-clamped)
const m = await client.metrics.get({ window: '30d' });
console.log(m.totals.runs, m.current.active_jobs);
```

## Errors

Non-2xx responses throw `NetswareError` with `status`, `code`, `message`, and
optional `details` (field-level validation errors). `retryAfter` is the number of seconds from a
`Retry-After` header (on 429 and 503), otherwise `null`, and `body` is the API's full JSON error
(including `docs` and `help` where given). If a non-2xx answer is not the API's
own JSON, such as a gateway's HTML error page during a short outage, `code` is `request_failed`
and `status` is the HTTP status. Timeouts and connection failures raise the standard Node.js errors,
not `NetswareError`.

## Timeouts, cancellation and safety

```ts
// One call with its own timeout and an AbortSignal:
const ac = new AbortController();
const job = await client.withOptions({ signal: ac.signal, timeoutMs: 5000 }).jobs.get(jobId);

// Name your app in the User-Agent:
const named = new Netsware('nw_live_xxx', { userAgentSuffix: 'my-app/1.2.0' });

// Use your own fetch (a wrapper, a polyfill), for all calls or for one scoped client:
const custom = new Netsware('nw_live_xxx', { fetch: myFetch });
```

A custom `fetch` must pass the request's `redirect` and `signal` options through unchanged: the
client asks for redirects to be refused and uses the signal for timeouts and cancellation. A
redirect that comes back anyway is still reported as `redirect_refused`.

Ids are encoded before they go into a request path, so an id can never point a call at a
different endpoint. The client never follows redirects, so your API key is only ever sent to the
API address you configured.
A redirect answer is reported as `NetswareError` with `code` `redirect_refused`. A timeout rejects
with an `AbortError` whose name is `TimeoutError`.

## License

MIT
