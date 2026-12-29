# Run Better Beads UI in Docker

**There is no login.** Anyone who can reach the port can read, change and delete
your issues. Keep the port on your own machine or on a network you trust. The
compose file publishes it on `127.0.0.1` only.

The image is built for amd64 and arm64. It contains `bd` 1.4.2.

## Start

You need a project folder that uses Beads. From a copy of this repository:

```sh
BEADS_WORKSPACE=/path/to/project docker compose up -d
```

In PowerShell:

```powershell
$env:BEADS_WORKSPACE = 'C:\path\to\project'
docker compose up -d
```

Then open <http://127.0.0.1:3000>. Every `docker compose` command needs
`BEADS_WORKSPACE`, so you can put it in a `.env` file next to `compose.yaml`.

Without compose:

```sh
docker run -d -p 127.0.0.1:3000:3000 -v /path/to/project:/workspace \
  ghcr.io/beyabay/better-beads-ui
```

For a folder that does not use Beads yet, create the database first:

```sh
docker compose exec better-beads-ui bd init
```

The UI finds the new database within a few seconds. Reload the page then.

## Settings

| Variable             | Use                                               |
| -------------------- | ------------------------------------------------- |
| `BEADS_WORKSPACE`    | Project folder to mount (required by compose)     |
| `BDUI_PORT`          | Port on your machine, default `3000`              |
| `BEADS_ACTOR`        | Name on your changes and comments, default `web`  |
| `BDUI_ALLOWED_HOSTS` | Extra host names that may open the UI, with comma |
| `BD_DISABLE_METRICS` | Set to `1` to stop `bd` sending usage numbers     |

IP addresses and `localhost` are always allowed. If you open the UI under
another name, add that name to `BDUI_ALLOWED_HOSTS`.

## Behind a reverse proxy

Set `BDUI_ALLOWED_HOSTS` to the name in the address bar of the browser, without
a port. `*` is not enough here: live updates need the name itself. The proxy has
to pass on WebSockets. A proxy that others can reach needs its own login.

An example for nginx, with `BDUI_ALLOWED_HOSTS=beads.example.com`:

```nginx
map $http_upgrade $connection_upgrade {
  default upgrade;
  '' close;
}

server {
  listen 80;
  server_name beads.example.com;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
  }
}
```

Use it under a name of its own, not under a path such as `/beads/`. No website
can show the UI in a frame.

## Jira

Configure `jira.url` and `jira.project` with `bd config set`, then give the
container `JIRA_API_TOKEN`, `JIRA_USERNAME` (for Jira Cloud) and `JIRA_URL`.
`bd` sends the token only to a URL that you set outside the project, so
`JIRA_URL` is needed even when `jira.url` is configured.

## Good to know

- The container runs as user id 1000. If your files belong to another user, add
  `user: '<uid>:<gid>'` to the service and set `HOME: /tmp` under `environment`.
- If you also run `bd` on your own machine, keep it at the same version. A newer
  `bd` can upgrade the database so that the older one cannot read it.
- With Docker Desktop, database locks may not reach across to your machine.
  Avoid writing with `bd` on your machine at the same moment as in the UI.

## Build it yourself

```sh
docker build -t better-beads-ui .
```
