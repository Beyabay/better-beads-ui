# Security

## Report a problem

Please report security problems privately, not in a public issue.

1. Open the **Security** tab of this repository.
2. Choose **Report a vulnerability**.

Say what an attacker can do, how to reproduce it, and which versions of Better
Beads UI and `bd` you used. You get an answer in the report itself.

Only the newest release gets fixes.

## What to know when you run it

- **There is no login.** Anyone who can reach the port can read, change and
  delete your issues.
- The server listens on `127.0.0.1` unless you set `HOST`. Do not open it to the
  internet. Put a reverse proxy with its own login in front if others need it.
- Requests under unknown host names and from other websites are refused.
  `BDUI_ALLOWED_HOSTS` adds host names you trust.
- A problem that needs someone who can already run commands on your machine is
  not a vulnerability.
