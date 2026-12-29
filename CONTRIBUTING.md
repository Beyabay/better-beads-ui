# Contributing

Bug reports, ideas and pull requests are welcome.

## Set up

You need Node 22 or newer, git and [bd](https://github.com/gastownhall/beads).

```sh
npm install
node scripts/create-demo.js ../bdui-demo
cd ../bdui-demo
node ../better-beads-ui/bin/bdui.js start --open
```

The demo folder holds made-up issues, so you can change anything in it.

## Before you open a pull request

```sh
npm run all
```

This runs lint, type checks, tests and the format check.
`npm run prettier:write` fixes the format.

## Code

- Plain JavaScript modules with JSDoc types. No TypeScript in runtime code.
- [AGENTS.md](AGENTS.md) holds the naming and test rules.
- A bug fix comes with a test that fails without it.
- The server talks to Beads through the `bd` command, never through the
  database.
- Do not edit `CHANGES.md`.

## Pull requests

Keep one change per pull request. Say what problem it solves and how you checked
it. Add a screenshot when the change is visible.

Security problems go a different way: see [SECURITY.md](SECURITY.md).
