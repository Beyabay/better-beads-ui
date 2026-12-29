# How followed lists stay up to date

A client follows lists of issues. The server sends each list once in full and
after that only what changed. `app/protocol.md` names the lists and every other
message.

## Pushes

```ts
type Push = {
  id: string; // the id the client picked in subscribe-list
  key: string; // the list it follows under that id: type and params
  revision: number; // grows with every push of the connection
} & (
  | { type: 'snapshot'; issues: Issue[] } // the whole list
  | { type: 'upsert'; issue: Issue } // new or changed, in full
  | { type: 'delete'; issue_id: string } // no longer in the list
  | { type: 'list-error'; error: { code: string; message: string } }
);
```

- `key` is the type with the params sorted by name, for example
  `all-issues?closed=true&parent=UI-1`. The reply to `subscribe-list` carries
  the same `key`. A push with another `key` than the one the client asked for
  last under that `id` belongs to an older request.
- `revision` counts the pushes of all lists of the connection. For one list it
  grows but skips numbers, and its first snapshot rarely has 1. After a
  reconnect it starts again.
- After a `list-error` the client keeps the issues it has. The next refresh that
  works sends what changed since.
- An `issue-detail` list gets a `delete` when somebody deletes the issue.

## Following a list

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  C->>S: subscribe-list { id, type, params }
  S-->>C: snapshot { id, key, revision, issues }
  S-->>C: reply { id, key }
  S-->>C: upsert / delete { id, key, revision, … }
  C->>S: unsubscribe-list { id }
  S-->>C: reply { id, unsubscribed: true }
```

The snapshot comes before the reply. When the list cannot be loaded, the reply
is an error with `details.key`, there is no snapshot, and the client does not
follow the list.

The last `subscribe-list` or `unsubscribe-list` for an `id` wins:

- A `subscribe-list` replaces the list under the same `id`, also one that is
  still loading. The older request gets the reply `{ id, superseded: true }` and
  no pushes.
- A `subscribe-list` for a list the client already follows sends a fresh
  snapshot.
- A `set-workspace` that changes the workspace drops every list of the
  connection in the same way.

## Example

```json
{
  "id": "evt-1730000000100",
  "ok": true,
  "type": "upsert",
  "payload": {
    "type": "upsert",
    "id": "tab:ready",
    "key": "ready-issues",
    "revision": 12,
    "issue": { "id": "UI-2", "title": "…", "status": "open" }
  }
}
```

## In the server

- `server/workspaces.js` has one `Workspace` per folder. It is shared by the
  connections on that folder and holds their lists, caches and database watcher.
  The watcher runs while at least one connection is on the folder.
- `server/subscriptions.js` has one `FollowedList` per `key` in a workspace.
  Clients that follow the same list share its `bd` call. Each one gets what it
  does not have yet: a snapshot, or the changes.
- A change in the database or an edit through the UI refreshes every followed
  list of the workspace. One refresh runs at a time. Changes that arrive
  meanwhile cause one more refresh after it.
