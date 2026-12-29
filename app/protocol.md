# beads-ui WebSocket Protocol (v2.0.0)

Note (2025-10-26)

- The server no longer implements legacy read RPCs `list-issues` and
  `epic-status`. Clients must use the push-only protocol described in
  `docs/protocol/issues-push-v2.md` (subscribe-list with per-subscription events
  snapshot/upsert/delete). The shapes below are retained for historical
  reference of v1.

This document defines the JSON messages exchanged between the browser client and
the local server.

- Transport: single WebSocket connection
- Encoding: JSON text frames
- Correlation: all request/response pairs share the same `id`

## Envelope Shapes

- RequestEnvelope: `{ id: string, type: string, payload?: any }`
- ReplyEnvelope:
  `{ id: string, ok: boolean, type: string, payload?: any, error?: { code: string, message: string, details?: any } }`

Server may send unsolicited events (e.g., subscription
`snapshot`/`upsert`/`delete`) using the ReplyEnvelope shape with `ok: true` and
a generated `id`.

## Message Types

- Removed in v2: `list-issues` (use subscriptions + push stores)
- `update-status` payload:
  `{ id: string, status: 'open'|'in_progress'|'blocked'|'deferred'|'closed' }`
  (bd's `pinned` and `hooked` statuses are machine-managed and rejected here),
  or any custom status the workspace configures in bd's `status.custom`
- `get-statuses` payload: `{}`. Reply payload:
  `{ custom_statuses: Array<{ name: string, category: string }> }`, the custom
  statuses `bd statuses --json` reports for the current workspace (empty when
  none are configured or bd has no `statuses` command)
- `get-capabilities` payload: `{}`. Reply payload:
  `{ bd_version: string, bd_minimum: string, bd_supported: boolean }`. The reply
  is a `bd_error` when bd is not installed.
- `list-error` (server event) payload:
  `{ id: string, error: { code: string, message: string, details?: any } }`. The
  list `id` could not be refreshed, for example because `bd` failed. It keeps
  the issues of the last refresh until the next one succeeds.
- `edit-text` payload:
  `{ id: string, field: 'title'|'description'|'acceptance'|'notes'|'design', value: string }`
- `update-priority` payload: `{ id: string, priority: 0|1|2|3|4 }`
- `create-issue` payload:
  `{ title: string, type?: 'bug'|'feature'|'task'|'epic'|'chore', priority?: 0|1|2|3|4, description?: string, labels?: string[], assignee?: string, parent?: string, due?: string }`,
  where `parent` is the id of an epic and `due` a date (`YYYY-MM-DD`). Reply
  payload: `{ created: true, id: string }`
- `update-due` payload: `{ id: string, due: string }`, where `due` is the picked
  day (`YYYY-MM-DD`) or `''` to clear it. The server stores 10:00 UTC of that
  day. Reply payload is the updated issue.
- `jira-status` payload: `{}`. Reply payload:
  `{ configured: boolean, last_sync: string, pending_push: number }`.
- `jira-pull` payload: `{}`. Imports from Jira. Reply payload:
  `{ summary: string }`, the output of `bd`.
- `jira-push` payload: `{ id: string }`. Sends that one issue to Jira. Reply
  payload: `{ summary: string }`. The server runs `jira-pull` and `jira-push`
  only for these messages.
- `list-ready` payload: `{}`
- Removed in v2: `subscribe-updates` and the `issues-changed` event. All list
  and detail updates flow via per-subscription push envelopes
  (`snapshot`/`upsert`/`delete`).
- `dep-add` payload: `{ a: string, b: string, view_id?: string }` where `a`
  depends on `b` (i.e., `a` is blocked by `b`). Reply payload is the updated
  issue for `view_id` (or `a` when omitted).
- `dep-remove` payload: `{ a: string, b: string, view_id?: string }` removing
  the `a` depends on `b` link. Reply payload is the updated issue for `view_id`
  (or `a`).
- `subscribe-list` with type `all-issues` takes the optional params
  `{ closed?: boolean, parent?: string }`. With `closed` the list holds every
  issue, closed ones included, without a limit. With `parent`, the id of an
  epic, it holds only the children of that epic.
- `list-labels` payload: `{}`. Reply payload is the labels in use in the current
  workspace, sorted: `string[]`.
- `list-workspaces` payload: `{}`. Reply payload:
  `{ workspaces: Workspace[], current }` where `Workspace` is
  `{ path: string, database: string, pid: number, version: string, branch?: string }`.
- `get-workspace` payload: `{}`. Reply payload, also the `current` above:
  `{ root_dir: string, db_path: string, branch?: string }`. `branch` is the git
  branch checked out in the folder. It is absent outside a git repository and
  for a detached HEAD.

## Mapping to `bd` CLI

- Removed in v2: `list-issues` → use subscriptions and push
  (`docs/protocol/issues-push-v2.md`)
- `update-status` → `bd update <id> --status <status>`
- `edit-text` → `bd update <id> --title <t>` or `--description <d>` or
  `--acceptance-criteria <a>` or `--notes <n>` or `--design <z>`
- `update-priority` → `bd update <id> --priority <n>`
- `create-issue` →
  `bd create --json --title=<t> --type=<type> --priority=<n> --description=<d> --labels=<csv> --assignee=<a> --parent=<id> --due=<day>T10:00:00Z`
- `update-due` → `bd update <id> --due <day>T10:00:00Z`, or `--due ''`
- `jira-status` → `bd jira status --json`
- `jira-pull` → `bd jira sync --pull`
- `jira-push` → `bd jira push <id>`
- `list-ready` → `bd ready --json`
- `list-labels` → `bd label list-all --json`
- `get-statuses` → `bd statuses --json`
- `get-capabilities` → `bd version`

## Errors

Errors follow the shape `{ code, message, details? }`. Common codes:

- `bad_request` – malformed payload or unknown type
- `not_found` – entity not found (e.g., issue id)
- `bd_error` – underlying `bd` command failed
