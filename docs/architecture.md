# Architecture of Better Beads UI

This document describes the high‑level architecture of Better Beads UI and the
data flow used between the browser SPA and the local Node.js server.

## Overview

- Local‑first single‑page app served by a localhost HTTP server
- WebSocket for data (request/response + server push events)
- Server bridges UI intents to the `bd` CLI and watches the active beads
  database for changes

```
+--------------+          ws://127.0.0.1:PORT/ws          +--------------------+
|  Browser SPA | <--------------------------------------> | HTTP + WS Server   |
|  (ESM, DOM)  |   requests (JSON) / replies + events     |  (Node.js, ESM)    |
+--------------+                                          +---------+----------+
        ^                                                            |
        |                                                            v
        |                                                       +----+-----+
        |                                                       |   bd     |
        |                                                       |  (CLI)   |
        |                                                       +----+-----+
        |                                                            |
        |                                     watches                v
        |------------------------------------ changes ------> [ beads database ]
```

## Components and Responsibilities

- UI (app/)
  - `app/main.js`: bootstraps shell, creates store/router, wires WS client,
    refreshes on push
  - Views: `app/views/list.js`, `app/views/detail.js` render issues and allow
    edits
  - Transport: `app/ws.js` persistent client with reconnect, correlation, and
    event dispatcher
  - Protocol: `app/protocol.js` shared message shapes, version, helpers, and
    type guards

- Server (server/)
  - Web: `server/app.js` (Express app), `server/index.js` (startup and wiring)
  - WebSocket: `server/ws.js` (connections, the messages that read, replies),
    `server/writes.js` (the messages that change issues), `server/validators.js`
    (what clients may send)
  - Lists: `server/workspaces.js` (one per project folder: lists, caches,
    watcher, refresh), `server/subscriptions.js` (who follows a list and what
    changed), `server/list-adapters.js` (the `bd` call of each list)
  - Access: `server/access.js` (refuse foreign origins and host names)
  - bd bridge: `server/bd-binary.js` (find `bd`), `server/bd-queue.js` (one `bd`
    at a time, people before refreshes), `server/bd.js` (run it with a time
    limit, leave out flags the installed version lacks, retry on a locked
    database)
  - DB resolution/watch: `server/db.js` (resolve active DB path),
    `server/watcher.js` (report changes)
  - Config: `server/config.js` (bind to `127.0.0.1`, default port 3000)

## Data Flow

1. User action in the UI creates a request `{ id, type, payload }` via
   `app/ws.js`.
2. Server validates and maps the request to a `bd` command (no shell; args array
   only).
3. Server replies with `{ id, ok, type, payload }` or `{ id, ok:false, error }`.
4. The edit, and every change the watcher reports, refreshes the lists that
   clients follow in that workspace. Clients receive `snapshot`, `upsert` and
   `delete`.

Every connection has its own workspace, so tabs and phones can look at different
projects at once. `app/protocol.md` is the reference for the messages and
`docs/protocol/issues-push-v2.md` for the lists.

## UI → bd Command Mapping

- Lists: `server/list-adapters.js`. Rows are read with `--brief`, without the
  long texts.
- Custom statuses: `bd statuses --json`. Each is folded into the list queries by
  its bd category: `all-issues` names every open status explicitly
  (`bd list --status open,…,<custom>`, since a default `bd list` omits the
  `frozen` and `done` ones), `closed-issues` adds the `done` ones, and the
  Board's `custom-status-issues` lists the open ones, one column each.
- Edits: `server/writes.js`, mostly `bd update <id> --<field> <value>`
- Description and design: `--body-file -` and `--design-file -`, with the text
  as the input of `bd`. A `-` means that input anyway, and a command line has no
  room for a long text.
- Notes: with `--force`, or `--clear-notes` for an empty text, because `bd` 1.4
  protects existing notes
- Link dependency: `bd dep add <a> <b>` (a depends on b)
- Create issue: `bd create --json --title=<title>` and one `--name=value` for
  each other field, so that a value may start with a dash

Rationale

- Use `--json` for read commands to ensure typed payloads.
- Avoid shell invocation; pass args array to `spawn` to prevent injection.
- Run `bd` in the folder of the workspace. `BEADS_DB` is set only for a
  workspace with a local SQLite file; otherwise `bd` finds its database itself.
- `bd` runs one at a time for all workspaces, because an embedded Dolt database
  can crash otherwise. A call is stopped after a minute (Jira after two), so
  that it cannot hold up the others for good.
- Reads run with `--readonly`, so that looking at an issue does not change the
  issue that `bd` commands without an id apply to.

## Issue Data Model (wire)

```ts
interface Issue {
  id: string;
  title?: string;
  description?: string;
  acceptance?: string;
  // Read side: every status bd can report. Only the five human-settable ones
  // are accepted by `update-status`.
  status?:
    | 'open'
    | 'in_progress'
    | 'blocked'
    | 'deferred'
    | 'closed'
    | 'pinned'
    | 'hooked'
    | string; // a custom status from bd's `status.custom`
  priority?: 0 | 1 | 2 | 3 | 4;
  dependencies?: Array<{
    id: string;
    title?: string;
    status?: string;
    priority?: number;
    issue_type?: string;
  }>;
  dependents?: Array<{
    id: string;
    title?: string;
    status?: string;
    priority?: number;
    issue_type?: string;
  }>;
}
```

Notes

- Fields are optional to allow partial views and forward compatibility.
- Additional properties may appear; clients should ignore unknown keys.

## Error Model and Versioning

- Error object: `{ code: string, message: string, details?: any }`
- The codes are listed in `app/protocol.md`.

## Security and Local Boundaries

- Server binds to `127.0.0.1` by default to keep traffic local.
- HTTP requests and WebSocket connections need a `Host` that is an IP address,
  `localhost`, a name in `.localhost`, `.local` or `.ts.net`, the configured
  `HOST` or listed in `BDUI_ALLOWED_HOSTS`. This stops DNS rebinding.
- A WebSocket connection with an `Origin` must come from the same host, so other
  websites open in the browser cannot read or change issues.
- An issue id that starts with a dash is refused, because `bd` would read it as
  a flag.
- Basic input validation at the WS boundary; unknown or malformed messages
  produce structured errors.
- A broken frame or a message over 4 MB ends only the connection it came from.
- No shell usage; `spawn` with args only; environment opt‑in via `BD_BIN`.
- `bd` and `git` are looked up on the `PATH` and started by their full path.
  Windows would otherwise prefer a `git.exe` in the project folder.

## Watcher Design

- The server resolves the active beads database (see `docs/db-watching.md`).
- Each workspace somebody uses has one watcher. It stops with the last
  connection on that workspace.
- The watcher asks the workspace for a refresh, the refresh pushes what changed,
  and the UI re-renders from its local stores.

## Risks & Open Questions

- Large databases and payload size
  - Owner: UI
  - Next: Add incremental refresh (fetch issue by id on hints)
- Cross‑platform DB path resolution nuances
  - Owner: Server
  - Next: Expand tests for Windows/macOS/Linux; document overrides

---

For the normative protocol reference and unit tests, see `app/protocol.md` and
`app/protocol.test.js`.
