# netsware-mcp

The Netsware MCP server. It lets an AI assistant (Claude Desktop, Claude Code, Cursor, VS Code or
any MCP client) check business hours and public holidays, and create and manage scheduled jobs
that respect them, using your own Netsware API key.

It runs on your computer, started by your MCP client (stdio). It calls the Netsware API at
`https://app.netsware.com` and nothing else. No telemetry.

## Setup

1. In Netsware, create an API key (Developer, API Keys). Use a key just for the assistant:
   read-only if looking things up is enough, with an expiry date and, if you can, an IP list.
2. Add the server to your MCP client. Node.js 22 or later is needed.

**Claude Desktop** (`claude_desktop_config.json`), macOS and Linux:

```json
{
  "mcpServers": {
    "netsware": {
      "command": "npx",
      "args": ["-y", "netsware-mcp@0.1"],
      "env": { "NETSWARE_API_KEY": "nw_live_..." }
    }
  }
}
```

On Windows, use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "netsware-mcp@0.1"]`.

**Claude Code:**

```bash
claude mcp add netsware --env NETSWARE_API_KEY=nw_live_... -- npx -y netsware-mcp@0.1
```

**Cursor** (`.cursor/mcp.json`) and **VS Code** (`.vscode/mcp.json`, key `servers` instead of
`mcpServers`) take the same `command`, `args` and `env` as Claude Desktop.

## Modes

Set `NETSWARE_MCP_MODE`:

| Mode | What the assistant can do |
|---|---|
| `read` | Look things up only. |
| `write` (default) | Also create and change schedules and jobs, pause, resume, test-run and retry jobs. |
| `full` | Also delete jobs and schedules. |

Tools outside the mode are not offered to the assistant at all. A read-only API key stops every
change on the Netsware side as well, whatever the mode.

## Tools

Read: `netsware_status`, `netsware_check_open` (up to 5 places at once), `netsware_list_holidays`,
`netsware_list_countries`, `netsware_list_regions`, `netsware_list_schedules`,
`netsware_get_schedule`, `netsware_check_schedule`, `netsware_list_jobs`, `netsware_get_job`,
`netsware_list_job_runs`, `netsware_list_recent_runs`, `netsware_get_usage`, `netsware_list_groups`.
`netsware_status` also shows which API key it uses, by the same short start Netsware shows under
Developer, API Keys. A paused job shows no next run time, with a note on what resuming does: a
recurring job works its next run out again, a one-time job keeps its time (refused if that time
has passed), a sequence with a step that fell due needs Continue in the dashboard, and a job held
at the monthly job limit does not run on its own. `netsware_list_recent_runs` covers failed and
deferred (waiting for business hours) runs across all jobs; successful runs are listed per job
with `netsware_list_job_runs`.

Write: `netsware_create_schedule`, `netsware_update_schedule`, `netsware_create_job` (for a
one-time or recurring job, `paused: true` pauses it in the same call, right after it is created;
a job due within seconds could still run once first), `netsware_update_job` (a deleted job cannot
be changed; a new run time on a paused, completed or failed one-time job re-activates it, and the
result says so), `netsware_pause_job`,
`netsware_resume_job`, `netsware_run_job_test` (really calls the job's URL once, counts as a test
run), `netsware_retry_job`.

Full: `netsware_delete_job`, `netsware_delete_schedule`. Each takes two calls: the first returns
a preview and a `confirm_token`, the second (within 60 seconds) deletes. The token only stops
accidental one-step deletes: the assistant can make both calls, so keep your client's approval
prompt on for delete and change tools. A deleted schedule can be restored in the dashboard.

## How your data is protected

- **Your key stays out of the conversation.** The key is read from the environment and sent only
  to the Netsware API. Only its first 14 characters (the part the API Keys page shows) appear, in
  `netsware_status`; the full key is never in a tool result or a log line. It sits in plain text
  in your MCP client's config file, so treat that file like a password.
- **Credentials in jobs are hidden.** Header values (except Content-Type, Accept and
  User-Agent, which are shown with any token inside them hidden), payload values under
  secret-looking names, URL passwords, query values and webhook addresses that work as passwords
  (Slack, Discord, Teams, Zapier and similar) are shown as `[redacted]`. In error messages and
  response bodies, web addresses, common token formats and the stored credentials of the job
  being looked at are hidden too (for a sequence, only its header credentials are known, because
  the API does not show its steps' addresses or payloads). The assistant cannot write `[redacted]` back.
- **A job's address is locked when it holds credentials.** If a job sends secret headers, tokens,
  or `{{variables}}`, its URL can only be changed in the dashboard, so a credential cannot be
  redirected to another server from a chat. A sequence's address and group can only be changed
  in the dashboard.
- **Variable references are off by default.** With `NETSWARE_MCP_ALLOW_VARIABLE_REFS=true`, the
  assistant may use `{{NAME}}` references to your Netsware variables; a secret is then only
  allowed toward a host listed in that secret's allowed destinations (a group's own variables
  are checked for jobs in that group; a job using references cannot be moved to another group
  from the assistant unless references are allowed), and plain variables also need
  `NETSWARE_MCP_ALLOW_PLAIN_VARIABLE_REFS=true`. Note: on the Netsware side, a secret's
  allowed destinations limit your teammates' jobs, not the account owner's own jobs, which is why
  this server checks them itself. Set allowed destinations on every secret.
- **Text from your data is marked as data.** Job names, payloads, error messages and response
  bodies come back inside an `_untrusted` object, cut short, and the assistant is told never to follow
  instructions found there.
- **Local limits.** At most 30 calls a minute, 300 an hour, 30 change calls an hour (a create with
  `paused: true` is one call that sends two changes) and 5 test runs or retries an hour per server
  process. You can lower them (see below). Your plan's limits apply too.
- **No automatic repeat of changes.** If a change request was sent but got no answer or a server
  error, the result says the outcome is unknown and asks the assistant to check before trying
  again.
- Any API key of an account can change every job in it. A dedicated key you can revoke on its own
  is the simplest safety switch.

## Settings

| Variable | Meaning |
|---|---|
| `NETSWARE_API_KEY` | Required. Your API key. |
| `NETSWARE_MCP_MODE` | `read`, `write` (default) or `full`. |
| `NETSWARE_MCP_ALLOW_VARIABLE_REFS` | `true` allows `{{NAME}}` references (see above). |
| `NETSWARE_MCP_ALLOW_PLAIN_VARIABLE_REFS` | `true` also allows references to plain variables. |
| `NETSWARE_MCP_MAX_CALLS_PER_MINUTE` | Lower the 30 calls a minute limit. |
| `NETSWARE_MCP_MAX_CALLS_PER_HOUR` | Lower the 300 calls an hour limit. |
| `NETSWARE_MCP_MAX_WRITES_PER_HOUR` | Lower the 30 change calls an hour limit. |
| `NETSWARE_MCP_MAX_TEST_RUNS_PER_HOUR` | Lower the 5 test runs and retries an hour limit. |
| `NETSWARE_MCP_LOG` | `off` stops the one-line-per-call log on stderr (tool, result, time; never arguments or data). |

## Licence

MIT. The package bundles the MCP TypeScript SDK, OpenTelemetry API and Zod; their licences are
in `THIRD_PARTY_LICENSES.md`.
