"""Netsware Python SDK — Business Hours + Scheduled Jobs APIs.

Usage:
    from netsware import Netsware, verify_webhook

    client = Netsware("nw_live_xxx")
    status = client.hours.check(timezone="Asia/Kolkata", country="IN")
    print(status["open"])

    sched = client.hours.create_schedule(
        name="Mumbai office",
        days=["MON", "TUE", "WED", "THU", "FRI"],
        open_time="09:00",
        close_time="18:00",
        timezone="Asia/Kolkata",
        country="IN",
    )

    job = client.jobs.schedule(
        name="Send reminder",
        url="https://example.com/webhook",
        run_at="2026-07-01T09:00:00",
        timezone="Asia/Kolkata",
        payload={"user_id": "123"},
    )

Only the Python standard library is used (urllib) — no third-party dependencies.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import urllib.parse
import urllib.request
from typing import Any, List, Optional

__all__ = ["Netsware", "NetswareError", "verify_webhook"]

DEFAULT_BASE_URL = "https://app.netsware.com"


class NetswareError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(f"[{status}] {code}: {message}")
        self.status = status
        self.code = code


class _Http:
    def __init__(self, api_key: str, base_url: str, timeout: float):
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout

    def request(self, method: str, path: str, query: Optional[dict] = None,
                body: Optional[dict] = None) -> Any:
        url = self._base_url + path
        if query:
            clean = {k: v for k, v in query.items() if v is not None}
            if clean:
                url += "?" + urllib.parse.urlencode(clean)
        if body is not None:
            # Omit None fields entirely — the API treats explicit null and
            # "absent" differently (optional fields reject null).
            body = {k: v for k, v in body.items() if v is not None}
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("X-API-Key", self._api_key)
        req.add_header("Content-Type", "application/json")
        req.add_header("User-Agent", "netsware-sdk-python/2.3.2")
        try:
            with urllib.request.urlopen(req, timeout=self._timeout) as resp:
                raw = resp.read().decode()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            # An error page from a proxy may use any character set.
            raw = e.read().decode("utf-8", "replace")
            try:
                payload = json.loads(raw)
            except Exception:
                payload = {}
            if not isinstance(payload, dict):
                payload = {}
            raise NetswareError(
                e.code,
                payload.get("error", "request_failed"),
                payload.get("message", f"Request failed with status {e.code}"),
            ) from None


def _csv(days) -> Optional[str]:
    """Join a list of weekday codes to the comma string the check query expects."""
    if days is None:
        return None
    if isinstance(days, str):
        return days
    return ",".join(days)


class _Hours:
    def __init__(self, http: _Http):
        self._http = http

    def check(self, timezone: str, country: str, timestamp: Optional[str] = None,
              open_time: Optional[str] = None, close_time: Optional[str] = None,
              days: Optional[List[str]] = None, region: Optional[str] = None) -> dict:
        """Check whether a business is open now. ``country`` is required."""
        return self._http.request("GET", "/v1/hours/check", query={
            "timezone": timezone, "country": country, "timestamp": timestamp,
            "open_time": open_time, "close_time": close_time,
            "days": _csv(days), "region": region,
        })

    def create_schedule(self, name: str, days: List[str], open_time: str, close_time: str,
                        timezone: Optional[str] = None, country: Optional[str] = None,
                        respect_holidays: bool = True, timezones: Optional[list] = None,
                        region: Optional[str] = None) -> dict:
        """Create a schedule. A single ``open_time``/``close_time`` applies to all
        ``days`` (list of MON..SUN). Pass ``timezones`` (list) for one per zone."""
        return self._http.request("POST", "/v1/hours/schedules", body={
            "name": name, "timezone": timezone, "timezones": timezones,
            "country_code": country, "region": region,
            "respect_holidays": respect_holidays,
            "days": days, "open_time": open_time, "close_time": close_time,
        })

    def list_schedules(self) -> dict:
        """List the API key's schedules."""
        return self._http.request("GET", "/v1/hours/schedules")

    def get_schedule(self, schedule_id: str) -> dict:
        """Fetch a schedule's full detail."""
        return self._http.request("GET", f"/v1/hours/schedules/{schedule_id}")

    def check_schedule(self, schedule_id: str) -> dict:
        """Check a saved schedule's current open/closed status."""
        return self._http.request("GET", f"/v1/hours/schedules/{schedule_id}/check")

    def update_schedule(self, schedule_id: str, name: str, days: List[str], open_time: str,
                        close_time: str, timezone: Optional[str] = None, country: Optional[str] = None,
                        respect_holidays: bool = True, region: Optional[str] = None) -> dict:
        """Update a schedule in place (keeps its id)."""
        return self._http.request("PUT", f"/v1/hours/schedules/{schedule_id}", body={
            "name": name, "timezone": timezone, "country_code": country, "region": region,
            "respect_holidays": respect_holidays,
            "days": days, "open_time": open_time, "close_time": close_time,
        })

    def delete_schedule(self, schedule_id: str, permanent: bool = False) -> dict:
        """Delete a schedule (soft by default; ``permanent=True`` hard-deletes)."""
        return self._http.request("DELETE", f"/v1/hours/schedules/{schedule_id}",
                                  query={"permanent": "true" if permanent else None})

    def schedule_stats(self) -> dict:
        """Count the API key's schedules by state: {"schedules": {total, active, disabled, deleted}}."""
        return self._http.request("GET", "/v1/hours/schedules/stats")

    def resolve_schedules(self, schedule_ids: List[str], match: Optional[str] = None) -> dict:
        """Combine several schedules: is ANY (default) or are ALL ("all") of them open now?"""
        return self._http.request("GET", "/v1/hours/schedules/resolve",
                                  query={"schedule_ids": ",".join(schedule_ids), "match": match})

    def set_schedule_active(self, schedule_id: str, is_active: bool) -> dict:
        """Turn a schedule on (True) or off (False) without changing its hours."""
        return self._http.request("PUT", f"/v1/hours/schedules/{schedule_id}/active",
                                  body={"is_active": is_active})

    def countries(self) -> dict:
        """Supported countries with their timezones and weekend days (0 = Sunday ... 6 = Saturday)."""
        return self._http.request("GET", "/v1/hours/meta/countries")

    def regions(self, country: str) -> dict:
        """States/regions of a country, for region and regions[]."""
        return self._http.request("GET", "/v1/hours/meta/regions", query={"country": country})

    def holidays(self, country: str, year: int, region: Optional[str] = None,
                 type: Optional[str] = None) -> Any:
        """List public holidays. ``region`` for state-level calendars; ``type`` to filter."""
        return self._http.request("GET", "/v1/hours/holidays",
                                  query={"country": country, "year": year, "region": region, "type": type})


class _Jobs:
    def __init__(self, http: _Http):
        self._http = http

    def schedule(self, url: str, run_at: str, timezone: Optional[str] = None, name: Optional[str] = None,
                 payload: Optional[dict] = None, headers: Optional[dict] = None,
                 retry: Optional[dict] = None, timeout_seconds: Optional[int] = None,
                 success_codes: Optional[list] = None, business_hours_schedule_id: Optional[str] = None,
                 timezones: Optional[list] = None) -> dict:
        """Schedule a one-time job. Pass ``timezones`` (list) for one per zone."""
        return self._http.request("POST", "/v1/jobs", body={
            "type": "once", "name": name, "url": url, "run_at": run_at,
            "timezone": timezone, "timezones": timezones, "payload": payload or {},
            "headers": headers, "retry": retry, "timeout_seconds": timeout_seconds,
            "success_codes": success_codes, "business_hours_schedule_id": business_hours_schedule_id,
        })

    def recurring(self, url: str, cron: str, timezone: Optional[str] = None, name: Optional[str] = None,
                  payload: Optional[dict] = None, headers: Optional[dict] = None,
                  retry: Optional[dict] = None, business_hours_schedule_id: Optional[str] = None,
                  timezones: Optional[list] = None) -> dict:
        """Schedule a recurring (cron) job. Pass ``timezones`` (list) for one per zone.

        ``retry`` is accepted but not used: a recurring job is not retried within a run. A
        failed run sends its failure alert and the job runs again at its next scheduled time.
        """
        return self._http.request("POST", "/v1/jobs", body={
            "type": "recurring", "name": name, "url": url, "cron": cron,
            "timezone": timezone, "timezones": timezones, "payload": payload or {},
            "headers": headers, "retry": retry,
            "business_hours_schedule_id": business_hours_schedule_id,
        })

    def sequence(self, timezone: str, steps: list, name: Optional[str] = None) -> dict:
        """Create a multi-step sequence job. ``steps`` = list of
        ``{"delay", "delay_unit", "url", "payload"}``."""
        return self._http.request("POST", "/v1/jobs", body={
            "type": "sequence", "name": name, "timezone": timezone, "steps": steps,
        })

    def list(self, status: Optional[str] = None, type: Optional[str] = None,
             search: Optional[str] = None) -> dict:
        return self._http.request("GET", "/v1/jobs",
                                  query={"status": status, "type": type, "search": search})

    def get(self, job_id: str) -> dict:
        """One job. ``next_run_at`` is the next eligible run (a sequence: its first waiting
        step; ``None`` for a held job). ``held_reason`` ``"job_limit_reached"``: held at the
        monthly job limit, will not run on its own (one-time job: new ``run_at`` via ``update``
        or ``run_now``; sequence: ``continue_sequence``). ``limit_reason``
        ``"job_limit_reached"``: a recurring job waiting for the monthly reset; it continues on
        its own. Sequences also carry ``steps`` (``step_number``, ``planned_at``, ``run_at``,
        ``status``, ``completed_at``).
        """
        return self._http.request("GET", f"/v1/jobs/{job_id}")

    def update(self, job_id: str, **fields) -> dict:
        """Update a job in place (its ``type`` is immutable). Pass any of: ``name``,
        ``url``, ``method``, ``timezone``, ``run_at``, ``cron``, ``payload``,
        ``headers``, ``retry``, ``timeout_seconds``, ``success_codes``,
        ``business_hours_schedule_id``/``_ids``, ``business_hours_match``."""
        return self._http.request("PUT", f"/v1/jobs/{job_id}", body=fields)

    def stats(self) -> dict:
        return self._http.request("GET", "/v1/jobs/stats")

    def logs(self, job_id: str, page: Optional[int] = None, limit: Optional[int] = None,
             status: Optional[str] = None) -> dict:
        """Execution logs for a job (newest first), paginated.

        Optional ``status`` filter (``success``/``failed``/``timeout``); the window is
        clamped to your plan retention and each row carries retry detail
        (``attempt_number``/``max_attempts``). Returns a flat
        ``{"logs": [...], "pagination": {...}}`` — ``logs`` is always a list.
        """
        query = {"page": page, "limit": limit, "status": status}
        return self._http.request("GET", f"/v1/jobs/{job_id}/logs", query=query)

    def run(self, job_id: str, run_id: str) -> dict:
        """One run in detail, with every attempt. ``run_id`` is the run UUID from the logs.

        404 if the run is older than your plan's history window.
        """
        return self._http.request("GET", f"/v1/jobs/{job_id}/runs/{run_id}")

    def cancel(self, job_id: str) -> dict:
        return self._http.request("DELETE", f"/v1/jobs/{job_id}")

    def pause(self, job_id: str) -> dict:
        return self._http.request("PUT", f"/v1/jobs/{job_id}/pause")

    def resume(self, job_id: str) -> dict:
        return self._http.request("PUT", f"/v1/jobs/{job_id}/resume")

    def retry(self, job_id: str) -> dict:
        return self._http.request("POST", f"/v1/jobs/{job_id}/retry")

    def trigger(self, job_id: str) -> dict:
        """A manual test run: runs once immediately and returns the result.

        Uses the separate test-run allowance, not the job execution allowance.
        Not for sequences (use ``retry``).
        """
        return self._http.request("POST", f"/v1/jobs/{job_id}/trigger")

    def run_now(self, job_id: str) -> dict:
        """Run a one-time job held at the monthly job limit as a REAL run, as soon as possible.

        For a job whose ``held_reason`` is ``"job_limit_reached"``. It uses the job execution
        allowance and follows the job's business hours, retries and alerts. Not a test (use
        ``trigger`` for that). Errors: 429 ``execution_limit_reached`` while the allowance is
        still used up (the job stays held); 422 ``invalid_state`` for a job that is not held.
        """
        return self._http.request("POST", f"/v1/jobs/{job_id}/run-now")

    def continue_sequence(self, job_id: str, overdue_steps: str) -> dict:
        """Continue a sequence held at the monthly job limit (or a disabled sequence with
        overdue steps). A held sequence never continues on its own.

        ``overdue_steps`` decides what happens to the steps whose time has passed:

        - ``"send_now"``: send them now, one at a time in their original order; later steps
          keep their times.
        - ``"shift"``: move all remaining steps to start now, keeping their original spacing.
        - ``"skip"``: mark them skipped (nothing is sent, no job run is used); later steps
          keep their times.

        Completed steps are never sent again. Returns the job with ``steps``. Errors: 429
        ``execution_limit_reached`` for ``send_now`` or ``shift`` while the allowance is used
        up (``skip`` still works); 422 ``invalid_state`` when the sequence is not waiting for
        this decision.
        """
        return self._http.request("POST", f"/v1/jobs/{job_id}/continue",
                                  body={"overdue_steps": overdue_steps})


class _Webhooks:
    def __init__(self, http: _Http):
        self._http = http

    # ── Endpoints (recommended): one URL subscribes to many events ──────────

    def register_endpoint(self, url: str, events: list) -> dict:
        """Register an endpoint (one URL) for many events. ``events`` is a list of
        ``{"product": ..., "event": ...}`` dicts. The response includes a signing
        ``secret``, shown once."""
        return self._http.request("POST", "/v1/webhooks/endpoints",
                                  body={"url": url, "events": events})

    def list_endpoints(self) -> dict:
        return self._http.request("GET", "/v1/webhooks/endpoints")

    def update_endpoint(self, endpoint_id: str, *, url: str = None,
                        is_active: bool = None, events: list = None) -> dict:
        """Edit an endpoint in place. The URL and signing secret are preserved;
        ``events`` (when given) fully replaces the endpoint's event set."""
        body = {}
        if url is not None:
            body["url"] = url
        if is_active is not None:
            body["is_active"] = is_active
        if events is not None:
            body["events"] = events
        return self._http.request("PATCH", f"/v1/webhooks/endpoints/{endpoint_id}", body=body)

    def delete_endpoint(self, endpoint_id: str) -> dict:
        return self._http.request("DELETE", f"/v1/webhooks/endpoints/{endpoint_id}")

    def test_endpoint(self, endpoint_id: str) -> dict:
        return self._http.request("POST", f"/v1/webhooks/endpoints/{endpoint_id}/test")

    def endpoint_deliveries(self, endpoint_id: str) -> dict:
        return self._http.request("GET", f"/v1/webhooks/endpoints/{endpoint_id}/deliveries")

    # ── Single-event (legacy): kept for back-compat; prefer endpoints ───────

    def register(self, product: str, event: str, url: str) -> dict:
        """Deprecated: prefer ``register_endpoint``. Register a single-event webhook.
        The response includes a signing ``secret``, shown once."""
        return self._http.request("POST", "/v1/webhooks",
                                  body={"product": product, "event": event, "url": url})

    def list(self) -> dict:
        return self._http.request("GET", "/v1/webhooks")

    def delete(self, webhook_id: str) -> dict:
        return self._http.request("DELETE", f"/v1/webhooks/{webhook_id}")

    def test(self, webhook_id: str) -> dict:
        return self._http.request("POST", f"/v1/webhooks/{webhook_id}/test")

    def deliveries(self, webhook_id: str) -> dict:
        return self._http.request("GET", f"/v1/webhooks/{webhook_id}/deliveries")


class _Groups:
    def __init__(self, http: _Http):
        self._http = http

    def list(self, page: Optional[int] = None, limit: Optional[int] = None) -> dict:
        """List groups (paginated)."""
        return self._http.request("GET", "/v1/groups", query={"page": page, "limit": limit})

    def get(self, group_id: str) -> dict:
        return self._http.request("GET", f"/v1/groups/{group_id}")

    def create(self, name: str) -> dict:
        return self._http.request("POST", "/v1/groups", body={"name": name})

    def rename(self, group_id: str, name: str) -> dict:
        return self._http.request("PATCH", f"/v1/groups/{group_id}", body={"name": name})

    def delete(self, group_id: str) -> dict:
        """Delete a group (its jobs are ungrouped, not deleted)."""
        return self._http.request("DELETE", f"/v1/groups/{group_id}")


class _Variables:
    def __init__(self, http: _Http):
        self._http = http

    def list(self, group_id: Optional[str] = None) -> dict:
        """List variables. Secret values come back as ``None`` (write-only)."""
        return self._http.request("GET", "/v1/variables", query={"group_id": group_id})

    def set(self, name: str, value: str, is_secret: bool = False,
            group_id: Optional[str] = None) -> dict:
        """Create or update a variable by name. A secret value is sealed at rest and
        can never be read back."""
        return self._http.request("PUT", "/v1/variables", body={
            "name": name, "value": value, "is_secret": is_secret, "group_id": group_id,
        })

    def delete(self, name: str, group_id: Optional[str] = None) -> dict:
        return self._http.request("DELETE", f"/v1/variables/{urllib.parse.quote(name)}",
                                  query={"group_id": group_id})


class _Runs:
    def __init__(self, http: _Http):
        self._http = http

    def list(self, status: str, since: Optional[str] = None, job: Optional[str] = None,
             page: Optional[int] = None, limit: Optional[int] = None) -> dict:
        """Account-wide failed/deferred feed ("what's broken everywhere?").

        ``status`` is required (``failed`` or ``deferred``); there is no success feed —
        use ``jobs.logs(id, status="success")`` for one job. ``since`` defaults to 24h,
        hard-capped at 7d. No ``total`` is returned (cursor pagination).
        """
        return self._http.request("GET", "/v1/runs", query={
            "status": status, "since": since, "job": job, "page": page, "limit": limit,
        })


class _Metrics:
    def __init__(self, http: _Http):
        self._http = http

    def get(self, window: Optional[str] = None) -> dict:
        """Daily monitoring rollups (default 30d; clamped to plan retention). ``window``
        one of 24h|48h|7d|30d|60d|90d. Series is a fixed small size (<=90 daily points)."""
        return self._http.request("GET", "/v1/metrics", query={"window": window})


class _Usage:
    def __init__(self, http: _Http):
        self._http = http

    def get(self) -> dict:
        """Current month's metered usage + plan limits for the account."""
        return self._http.request("GET", "/v1/usage")


class Netsware:
    def __init__(self, api_key: str, base_url: str = DEFAULT_BASE_URL, timeout: float = 30.0):
        if not api_key:
            raise ValueError("Netsware: an API key is required")
        http = _Http(api_key, base_url, timeout)
        self.hours = _Hours(http)
        self.jobs = _Jobs(http)
        self.groups = _Groups(http)
        self.variables = _Variables(http)
        self.runs = _Runs(http)
        self.metrics = _Metrics(http)
        self.webhooks = _Webhooks(http)
        self.usage = _Usage(http)


def verify_webhook(payload, signature: Optional[str], timestamp,
                   secret: str, tolerance_seconds: int = 300) -> bool:
    """Verify a Netsware webhook signature (constant-time + replay window).

    Prefer passing the RAW request body string as ``payload``; a parsed dict is
    re-serialized and may not reproduce the exact signed bytes (false negative).
    """
    if not signature or timestamp is None or not secret:
        return False
    try:
        ts = int(timestamp)
    except (TypeError, ValueError):
        return False
    if abs(time.time() - ts) > tolerance_seconds:
        return False
    ts_raw = str(timestamp)
    body = payload if isinstance(payload, str) else json.dumps(payload, separators=(",", ":"))
    expected = hmac.new(secret.encode(), f"{ts_raw}.{body}".encode(), hashlib.sha256).hexdigest()
    provided = signature[7:] if signature.startswith("sha256=") else signature
    return hmac.compare_digest(expected, provided)
