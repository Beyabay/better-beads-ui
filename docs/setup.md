# Set up Better Beads UI

You need [Node](https://nodejs.org) 22 or newer and
[`bd`](https://github.com/gastownhall/beads#-installation) 1.0 or newer.

```sh
npm install -g better-beads-ui
```

Then start it in a project that has Beads:

```sh
bdui start --open
```

Run `bdui start` in another project to add that one to the same page.
`bdui stop` ends the server.

## If you have beads-ui installed

It has the same command, so stop it and remove it before you install this one:

```sh
bdui stop
npm rm -g beads-ui
```

Your theme and filters stay, because both programs save them under the same
names in your browser.

## Options

| Option of `bdui start` and `bdui restart` | What it does           |
| ----------------------------------------- | ---------------------- |
| `--open`                                  | Opens the browser      |
| `--host <address>`                        | Address to listen on   |
| `--port <number>`                         | Port to listen on      |
| `-d`, `--debug`                           | Writes more to the log |

`bdui --help` and `bdui --version` work without a command.

## Environment variables

| Variable             | Default                                                            | What it does                                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`               | `127.0.0.1`                                                        | Address to listen on, like `--host`                                                                                                                                              |
| `PORT`               | `3000`                                                             | Port to listen on, like `--port`. If it is taken and you did not use `--port`, `bdui` tries the next nine.                                                                       |
| `BDUI_ALLOWED_HOSTS` | none                                                               | Extra host names that may open the UI, separated by commas. IP addresses, `localhost`, `*.local` and `*.ts.net` always may. `*` allows every name and turns this protection off. |
| `BD_BIN`             | `bd` on the `PATH`                                                 | Path of the `bd` program                                                                                                                                                         |
| `BDUI_BD_SANDBOX`    | on                                                                 | The UI runs `bd` with `--sandbox`, which turns off the automatic push of Dolt. Set it to `0` to let `bd` push.                                                                   |
| `BDUI_RUNTIME_DIR`   | `$XDG_RUNTIME_DIR/better-beads-ui`, or a folder in the temp folder | Where `bdui` keeps its process id and `daemon.log`                                                                                                                               |
| `BEADS_DB`           | found from the current folder                                      | Database to open. `bd` reads it too.                                                                                                                                             |
| `BEADS_REGISTRY_DIR` | `~/.beads`, or `$XDG_DATA_HOME/beads`                              | Folder of the `registry.json` that lists your workspaces                                                                                                                         |
| `DEBUG`              | none                                                               | Which parts write to the log, for example `better-beads-ui:*`                                                                                                                    |

`bd` gets the whole environment, so its own variables work as well, such as
`BEADS_ACTOR` for the name on your changes. The
[Docker page](docker.md#settings) lists the variables of the compose file.

## Log of the browser

To see it, run `localStorage.debug = 'better-beads-ui:*'` in its console and
reload the page.
