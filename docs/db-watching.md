# DB Watching and Resolution

The server watches the active beads database for changes and schedules a refresh
of active list subscriptions. Clients receive `snapshot`/`upsert`/`delete`
envelopes for their active subscriptions.

## Resolution Order

The DB path is resolved to match beads CLI precedence:

1. `--db <path>` flag (when forced by the server configuration)
2. `BEADS_DB` environment variable
3. Nearest `.beads/*.db` by walking up from the server `root_dir`
4. Nearest `.beads/metadata.json`, which marks a workspace without a SQLite
   file, for example one on Dolt
5. `~/.beads/default.db` fallback

`bd` runs in the folder of the workspace. A SQLite file found by step 3 is
passed on in `BEADS_DB`, so the watcher and `bd` use the same database.

## Embedded Dolt

An embedded Dolt database is a folder in which reads change files too. The
server watches the manifest of the database
(`.beads/embeddeddolt/<database>/.dolt/noms/manifest`) and compares its content,
which only a write changes. This also works when `BEADS_DB` names `.beads`, the
folder `.beads/embeddeddolt` or a `beads.db` in `.beads`.

## Behavior When Missing

If no database exists at the resolved path (e.g., before `bd init`), the server
will still attempt to bind a watcher on the containing directory and log a clear
warning. Initialize a database with one of:

- `bd --db /path/to/file.db init`
- `export BEADS_DB=/path/to/file.db && bd init`
- `bd init` in a workspace with a `.beads/` directory

After initialization, changes will be detected without restarting the server.
The watcher can rebind when the workspace or configuration changes at runtime.
