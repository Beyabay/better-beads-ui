# WebSocket protocol

The browser and the local server exchange JSON text frames over one WebSocket
connection, `/ws`. Messages are defined in `app/protocol.js`. How followed lists
are kept up to date is described in `docs/protocol/issues-push-v2.md`.

## Envelopes

- Request: `{ id: string, type: string, payload?: object }`
- Reply: `{ id, ok: true, type, payload }` or
  `{ id, ok: false, type, error: { code, message, details? } }`, with the `id`
  and `type` of the request
- Push: the shape of a reply with `ok: true` and an `id` of its own. The types
  are `snapshot`, `upsert`, `delete` and `list-error`.

Requests do not wait for each other, so replies may arrive in another order.

## Connection

- `ping` payload: `{}`. Reply payload: `{ ts: number }`. Answered at once, also
  while `bd` is busy.
- Every connection has a workspace of its own. It starts in the folder the
  server was started for. After a reconnect the client sends `set-workspace`
  again.
- A message over 4 MB ends the connection.

## Workspaces

- `set-workspace` payload: `{ path: string }`. Reply payload:
  `{ changed: boolean, workspace: { root_dir: string, db_path: string } }`.
  Moves this connection only. With `changed: true` it follows no lists anymore,
  not even those that were still loading, and subscribes again. With
  `changed: false` its lists go on.
- `list-workspaces` payload: `{}`. Reply payload:
  `{ workspaces: Workspace[], current }`. A `Workspace` is
  `{ path, database, pid, version, branch? }`. `current` is the workspace of
  this connection: `{ root_dir, db_path, branch? }`. `branch` is the git branch
  checked out in the folder. It is absent outside a git repository and for a
  detached HEAD.

## Lists

- `subscribe-list` payload: `{ id: string, type: string, params?: object }`. The
  client picks the `id`. Reply payload: `{ id, key }`, or
  `{ id, superseded: true }`.
- `unsubscribe-list` payload: `{ id: string }`. Reply payload:
  `{ id, unsubscribed: boolean }`.

| Type                    | Params                        | Issues                                                                                                    |
| ----------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| `all-issues`            | `closed?`, `parent?`, `full?` | Open ones. `closed: true` adds the closed ones. `parent` keeps the children of one epic.                  |
| `ready-issues`          |                               | Open ones that nothing blocks                                                                             |
| `blocked-issues`        |                               | Open ones that wait for another issue                                                                     |
| `status-blocked-issues` |                               | Status `blocked`                                                                                          |
| `in-progress-issues`    |                               | Status `in_progress`                                                                                      |
| `custom-status-issues`  |                               | An open custom status                                                                                     |
| `closed-issues`         | `since?` (epoch ms)           | `closed` or a custom status of the category `done`. `since` keeps those finished at or after that moment. |
| `epics`                 |                               | Epics with `total_children` and `closed_children`                                                         |
| `issue-detail`          | `id`                          | One issue with its dependencies and dependents                                                            |

The rows of `all-issues`, `ready-issues`, `status-blocked-issues`,
`in-progress-issues`, `custom-status-issues` and `closed-issues` come without
`description`, `design`, `acceptance_criteria` and `notes`. `full: true` brings
the texts back for `all-issues`. A `bd` older than `--brief` always sends them.

`bd` stores no closing time for a custom status, so `since` compares
`updated_at` where `closed_at` is `null`.

A type or param that is not in the table is a `bad_request`.

## Reading

- `get-comments` payload: `{ id: string }`. Reply payload: `Comment[]`
- `list-labels` payload: `{}`. Reply payload: the labels in use, sorted:
  `string[]`
- `get-statuses` payload: `{}`. Reply payload:
  `{ custom_statuses: Array<{ name: string, category: string }> }`. Empty when
  none are configured or `bd` has no `statuses` command.
- `get-capabilities` payload: `{}`. Reply payload:
  `{ bd_version: string, bd_minimum: string, bd_supported: boolean }`. A
  `bd_error` when `bd` is not installed.
- `jira-status` payload: `{}`. Reply payload:
  `{ configured: boolean, last_sync: string, pending_push: number }`

## Editing

These reply with the issue after the edit, as `issue-detail` has it: one object,
with times in epoch ms.

- `update-status` payload: `{ id, status }`. The status is `open`,
  `in_progress`, `blocked`, `deferred`, `closed` or a custom status of the
  workspace. `pinned` and `hooked` belong to `bd` and are refused.
- `update-priority` payload: `{ id, priority: 0|1|2|3|4 }`
- `update-type` payload: `{ id, type }`
- `update-assignee` payload: `{ id, assignee: string }`. `''` clears it.
- `update-due` payload: `{ id, due: string }`. The picked day (`YYYY-MM-DD`), or
  `''` to clear it. The server stores 10:00 UTC of that day.
- `edit-text` payload:
  `{ id, field: 'title'|'description'|'acceptance'|'notes'|'design', value: string }`
- `label-add` and `label-remove` payload: `{ id, label: string }`
- `dep-add` and `dep-remove` payload: `{ a, b, view_id? }`. `a` depends on `b`.
  The reply is the issue `view_id`, or `a` without it.

These have replies of their own.

- `create-issue` payload:
  `{ title, type?, priority?, description?, labels?: string[], assignee?, parent?, due? }`.
  `parent` is the id of an epic. Reply payload: `{ created: true, id: string }`
- `delete-issue` payload: `{ id }`. Reply payload:
  `{ deleted: true, id: string }`
- `add-comment` payload: `{ id, text: string }`. Reply payload: `Comment[]`
- `jira-pull` payload: `{}`. Imports from Jira. Reply payload:
  `{ summary: string }`, the output of `bd`
- `jira-push` payload: `{ id }`. Sends that one issue to Jira. Reply payload:
  `{ summary: string }`. The server runs `jira-pull` and `jira-push` only for
  these messages.

## Errors

- `bad_request`: the message breaks the protocol. Nothing was run.
- `not_found`: there is no such issue to follow. An edit of a missing issue is a
  `bd_error`.
- `bd_error`: `bd` failed. The message is what `bd` printed.
- `unknown_type`: the server does not know the message type.
- `bad_json`: the frame is not JSON.
- `internal_error`: a fault in the server, which also logs it.
