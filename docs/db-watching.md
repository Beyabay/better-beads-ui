# DB Watching and Resolution

The server watches the database of every workspace that a client is on, with one
watcher per workspace. A change refreshes the lists that clients follow in that
workspace. The watcher stops when the last client leaves.

## Resolution Order

The DB path is resolved to match beads CLI precedence:

1. `--db <path>` flag (when forced by the server configuration)
2. `BEADS_DB` environment variable
3. Nearest `.beads/*.db` by walking up from the folder of the workspace
4. Nearest `.beads/metadata.json`, which marks a workspace without a SQLite
   file, for example one on Dolt
5. `~/.beads/default.db` fallback

In a git worktree, step 4 looks in the main project, as `bd` does. A worktree
with a database of its own (`.beads/embeddeddolt`) keeps using that one.

`bd` runs in the folder of the workspace. A SQLite file found by step 3 is
passed on in `BEADS_DB`, so the watcher and `bd` use the same database.

## Embedded Dolt

An embedded Dolt database is a folder in which reads change files too. The
server watches the manifest of the database
(`.beads/embeddeddolt/<database>/.dolt/noms/manifest`) and compares its content,
which only a write changes. This also works when `BEADS_DB` names `.beads`, the
folder `.beads/embeddeddolt` or a `beads.db` in `.beads`.

## Dolt server

When `bd` uses a Dolt server, the server watches the files in `.beads`, except
`dolt-server.*` and `*.lock`, which also change when nothing was edited. `bd`
touches a file there when an issue is created, updated or closed. A comment or
label that is added outside the UI shows up with the next such change.

## When the database is missing

The server looks for the database every two seconds. It finds one that is
created, moved or replaced after the start, for example by `bd init`, and then
refreshes the open lists. When the folder of the database is deleted, the server
stops watching it and looks again.
