# ADR 001: Push-only lists

```
Date: 2025-10-26
Status: Accepted. ADR 002 replaced the way the client stores the data.
```

## Context

The first versions of beads-ui mixed two ways to fill a list. The server pushed
updates, and the views also asked for whole lists with the messages
`list-issues` and `epic-status`. Each view needed code to join the two.

## Decision

- Every list on the screen is a subscription. The client sends `subscribe-list`
  with an id of its own and the type of the list. The server answers with a
  `snapshot` and then sends an `upsert` or a `delete` for each change.
- A view draws only what was pushed to it. `list-issues` and `epic-status` are
  gone.
- Changes, such as a new status, stay requests with a reply.
- The open issue is a subscription too, of the type `issue-detail`.

## Consequences

- An edit from the terminal reaches the screen the same way as an edit from the
  UI.
- The server can join several changes into one refresh.
- A view has to end its subscriptions when it closes. Otherwise the server keeps
  refreshing lists that nobody sees.

## Where it is today

- `listsFor()` in `app/data/view-lists.js` names the lists that each view
  follows.
- [ADR 002](002-per-subscription-stores-and-full-issue-push.md) describes the
  store behind each list.
- [The protocol](../protocol/issues-push-v2.md) describes the messages.
