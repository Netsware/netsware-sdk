# netsware-sdk

Official Python SDK for the [Netsware](https://netsware.com) API: Business Hours,
Scheduled Jobs, and Webhooks. Pure standard library, no dependencies.

## Install

```bash
pip install netsware-sdk
```

## Quickstart

```python
from netsware import Netsware, verify_webhook

client = Netsware("nw_live_xxx")

# Is a business open right now?
status = client.hours.check(timezone="Asia/Kolkata", country="IN")
print(status["open"])

# Create a business-hours schedule
sched = client.hours.create_schedule(
    name="Mumbai office",
    days=["MON", "TUE", "WED", "THU", "FRI"],
    open_time="09:00",
    close_time="18:00",
    timezone="Asia/Kolkata",
    country="IN",
)

# Combine schedules, switch one off, list countries and regions
client.hours.schedule_stats()                                   # {"schedules": {total, active, ...}}
client.hours.resolve_schedules([sched["id"], other_id], match="all")  # open only if all are open
client.hours.set_schedule_active(sched["id"], False)            # off, hours unchanged
client.hours.countries()
client.hours.regions("US")

# Schedule a one-time job
job = client.jobs.schedule(
    name="Send reminder",
    url="https://example.com/webhook",
    run_at="2026-07-01T09:00:00",
    timezone="Asia/Kolkata",
    payload={"user_id": "123"},
)

# Register a webhook (one event per registration)
hook = client.webhooks.register(
    product="scheduled_jobs",
    event="job.completed",
    url="https://example.com/events",
)
```

## Verifying webhook signatures

Pass the **raw** request body string for a byte-exact check:

```python
ok = verify_webhook(
    payload=raw_body,                       # raw request body (string)
    signature=headers["X-Netsware-Signature"],
    timestamp=headers["X-Netsware-Timestamp"],
    secret="whsec_...",
)
if not ok:
    ...  # reject
```

## Groups, variables, runs & metrics

```python
# Organize jobs into groups
g = client.groups.create("Nightly")
client.groups.rename(g["id"], "Nightly batch")

# Reusable values + secrets (secret values are WRITE-ONLY: list() returns value=None)
client.variables.set("API_BASE_URL", "https://api.acme.io")
client.variables.set("API_TOKEN", "t0ken", is_secret=True)

# What's broken everywhere? (status is required; success has no account-wide feed)
failing = client.runs.list(status="failed", since="24h")

# Per-job history filtered by outcome (retention-clamped)
errs = client.jobs.logs(job["id"], status="failed")
if errs["logs"] and errs["logs"][0].get("run_id"):
    run = client.jobs.run(job["id"], errs["logs"][0]["run_id"])  # one run, every attempt

# Daily monitoring rollups for your own NOC/monitor (default 30d, plan-clamped)
m = client.metrics.get(window="30d")
print(m["totals"]["runs"], m["current"]["active_jobs"])
```

## Jobs held at the monthly job limit

A one-time job or sequence that becomes due while your monthly job run allowance is exhausted
is held instead of running late. It will not run automatically, even after the allowance resets.
You must run a held one-time job with `run_now` or continue a held sequence with
`continue_sequence`.

A recurring job keeps its schedule and resumes automatically after the allowance resets.

```python
held = client.jobs.get(job["id"])
if held["held_reason"] == "job_limit_reached":
    if held["type"] == "sequence":
        # Decide what happens to the overdue steps: "send_now", "shift" or "skip".
        seq = client.jobs.continue_sequence(held["id"], "shift")
        print(seq["steps"])  # step_number, planned_at, run_at, status, completed_at
    else:
        client.jobs.run_now(held["id"])  # a real run that uses the job allowance
```

## Errors

Non-2xx responses raise `NetswareError` with `status`, `code`, `retry_after` (seconds from a
`Retry-After` header on 429 and 503, otherwise `None`) and `body` (the API's full JSON error). If a non-2xx answer is not the API's
own JSON, such as a gateway's HTML error page during a short outage, `code` is `request_failed`
and `status` is the HTTP status. Timeouts and connection failures raise the standard Python errors,
not `NetswareError`.

## Configuration

```python
client = Netsware("nw_live_xxx", base_url="https://app.netsware.com", timeout=30.0,
                  user_agent_suffix="my-app/1.2.0")
```

Other job fields go in by their API name, for example
`client.jobs.recurring(url=..., cron=..., timezone=..., method="PUT", group_id="grp_...", success_match="ok")`.
`paused=True` on `schedule` or `recurring` creates the job paused; it runs only after `client.jobs.resume(job_id)`.
`client.hours.list_schedules(status="active", country="US", limit=50)` filters and pages schedules.
The client uses its own URL opener (no redirects), so `urllib.request.install_opener` does not apply
to it; proxy settings from the environment are read when the module is imported.

Ids are encoded before they go into a request path, so an id can never point a call at a
different endpoint. The client never follows redirects, so your API key is only ever sent to the
API address you configured.

Full API reference: <https://netsware.com/docs>.

MIT © Netsware Cloud Solutions LLP
