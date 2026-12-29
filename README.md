<p align="center">
  <img src="media/readme/banner.svg" width="100%" alt="Better Beads UI, with Froggor, a round green bead whose hole is its mouth.">
</p>

<p align="center">
  <strong>A local web board for <a href="https://github.com/gastownhall/beads">Beads</a> that fits your phone as well as your desktop.</strong><br>
  See what your coding agents work on, and change it without the terminal.
</p>

<p align="center">
  <a href="https://github.com/Beyabay/better-beads-ui/releases/latest"><img src="https://img.shields.io/github/v/release/Beyabay/better-beads-ui?style=flat-square&labelColor=12283a&color=1b6a66&label=release" alt="Latest release"></a>
  <a href="https://github.com/Beyabay/better-beads-ui/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Beyabay/better-beads-ui/ci.yml?branch=main&style=flat-square&labelColor=12283a&label=tests" alt="State of the tests"></a>
  <img src="https://img.shields.io/badge/bd-1.0_or_newer-1b6a66?style=flat-square&labelColor=12283a" alt="Works with bd 1.0 or newer">
  <img src="https://img.shields.io/badge/Node-22_or_newer-1b6a66?style=flat-square&labelColor=12283a" alt="Needs Node 22 or newer">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-1b6a66?style=flat-square&labelColor=12283a" alt="Licence: MIT"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#better-than-the-original">Better than the original</a> ·
  <a href="#what-you-can-do">What you can do</a> ·
  <a href="#docker">Docker</a> ·
  <a href="#settings">Settings</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/readme/hero-dark.webp">
    <img src="media/readme/hero-light.webp" width="100%" alt="The board on a desktop screen, with the columns Blocked, Ready, In progress and Closed. Froggor sleeps in the empty Closed column. In front of it, a phone shows the same board one column at a time.">
  </picture>
</p>

[Beads](https://github.com/gastownhall/beads) is an issue tracker for coding
agents that you use with the command `bd`. Better Beads UI shows its issues in
your browser and follows the changes that you and your agents make. It runs on
your own computer and needs no account.

It is made from [beads-ui](https://github.com/mantoni/beads-ui) 0.12.6 by
Maximilian Antoni, with its full history. The views are new. The command is
still `bdui`.

## Install

You need [Node](https://nodejs.org) 22 or newer and
[`bd`](https://github.com/gastownhall/beads#-installation).

```sh
npm install -g https://github.com/Beyabay/better-beads-ui/releases/latest/download/better-beads-ui.tgz
```

Then start it in a project that has Beads:

```sh
bdui start --open
```

Run `bdui start` in another project to add that one to the same page.
`bdui stop` ends the server.

> [!IMPORTANT]
>
> **Do you have the original installed?** It has the same command, so stop it
> and remove it before you install this one:
>
> ```sh
> bdui stop
> npm rm -g beads-ui
> ```
>
> Your theme and filters stay, because both programs save them under the same
> names in your browser.

## Better than the original

<p align="center">
  <img src="media/readme/before-after.webp" width="760" alt="The same board with the same issues on the same phone. In beads-ui 0.12.6 the page is wider than the screen and is cut off at the right. In Better Beads UI it fits.">
</p>

|                                               | beads-ui 0.12.6           | Better Beads UI                                          |
| --------------------------------------------- | ------------------------- | -------------------------------------------------------- |
| **Sideways scrolling on a 390 px wide phone** | 252 px                    | **0 px**                                                 |
| **Sideways scrolling on a 320 px wide phone** | 322 px                    | **0 px**                                                 |
| **Move a card on a touch screen**             | Cards can only be dragged | A menu on each card                                      |
| **Search**                                    | The Issues view           | Every issue from every view, closed ones too             |
| **Filter by label, person and epic**          | No                        | Label and person in every view, epic in Issues and Board |
| **Due dates**                                 | No                        | Set them, see them, spot late ones                       |
| **Ready and Closed lists**                    | Stop at 1,000 issues      | Complete                                                 |
| **`bd` from npm on Windows**                  | Every call fails          | Works                                                    |
| **Another program has the database locked**   | An error                  | Tries again for about 3 seconds                          |
| **Docker image and Jira**                     | No                        | Yes                                                      |

<details>
<summary><strong>How we measured the scrolling</strong></summary>

<br>

We opened both programs in headless Chromium with the 29 made-up issues of
`scripts/create-demo.js`, at 390 and 320 px. The number is the width of the page
minus the width of the screen, after everything had loaded. The Issues, Board
and Epics views of the original gave the same number. While the original loads,
its spinner adds another 32 px.

</details>

## What you can do

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/readme/issue-dark.webp">
    <img src="media/readme/issue-light.webp" width="100%" alt="An open issue in a panel over the board, with its description, status, priority, assignee, due date, labels, linked issues and comments.">
  </picture>
</p>

|                    |                                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Board**          | Blocked, Ready, In progress and Closed, plus a column for each of your own open statuses. Drag a card, or pick a column from its menu. A blocked card names the issues it waits for. |
| **Issues**         | One list in the order you pick. Change a row in place. Show open work, only what is ready, everything, or the statuses and types you pick.                                           |
| **Epics**          | Every epic with a count for each status. The filters look at its issues too. Open one to see and edit its issues. The page remembers which ones you opened.                          |
| **One issue**      | Edit the title, texts, status, priority, type, assignee, due date, labels and links. Write comments in Markdown.                                                                     |
| **New issue**      | Type a title and press Enter. The epic, assignee, labels and due date unfold below.                                                                                                  |
| **Search**         | <kbd>Ctrl</kbd> <kbd>K</kbd> finds issues by id, title, label, person or description, and runs commands.                                                                             |
| **Filters**        | Words, label, person and epic, next to the name of the view. On a phone they are behind one Filter button. They stay when you change the view or reload.                             |
| **Columns**        | Under Show, turn on or off labels, due dates, the last change and the creation date in the lists.                                                                                    |
| **Workspaces**     | Switch between projects. Each browser tab keeps its own. Two folders with the same name show their parent folder, and pointing at the name shows the git branch.                     |
| **Links**          | Copy a link that opens an issue in the right workspace.                                                                                                                              |
| **Live**           | Changes from agents and the terminal appear without a reload.                                                                                                                        |
| **Agents**         | See which agent holds an issue, if your tools write that into it. The board does not move an issue while an agent holds it.                                                          |
| **Light and dark** | Follows your system until you choose.                                                                                                                                                |
| **Safety**         | The server listens on your own computer only, and refuses requests from other websites.                                                                                              |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/readme/epics-dark.webp">
    <img src="media/readme/epics-light.webp" width="100%" alt="The Epics view. Each epic shows how many of its issues are closed, in progress and open. One epic is open and lists its issues.">
  </picture>
</p>

<details>
<summary><strong>Keyboard shortcuts</strong></summary>

<br>

| Key                                          | What it does               |
| -------------------------------------------- | -------------------------- |
| <kbd>Ctrl</kbd> <kbd>K</kbd> or <kbd>/</kbd> | Search issues and commands |
| <kbd>C</kbd>                                 | New issue                  |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>       | Issues, Board, Epics       |
| <kbd>F</kbd>                                 | Filter this view           |
| <kbd>J</kbd> <kbd>K</kbd>                    | Next and previous issue    |
| <kbd>Enter</kbd>                             | Open the issue             |
| <kbd>Esc</kbd>                               | Close                      |
| <kbd>T</kbd>                                 | Light or dark              |
| <kbd>?</kbd>                                 | Show this list             |

On a Mac, <kbd>Cmd</kbd> <kbd>K</kbd> works too.

</details>

## Froggor

<table align="center">
  <tr align="center">
    <td><img src="media/readme/froggor-sleeps.svg" width="192" height="144" alt="Froggor sleeps."></td>
    <td><img src="media/readme/froggor-eats.svg" width="192" height="144" alt="Froggor catches a bead with his mouth and swallows it."></td>
    <td><img src="media/readme/froggor-all-done.svg" width="192" height="144" alt="Froggor balances a green bead on his head."></td>
    <td><img src="media/readme/froggor-hiccup.svg" width="192" height="144" alt="Froggor has the hiccups, and a bead pops out."></td>
  </tr>
  <tr align="center">
    <td>An empty column</td>
    <td>You close an issue</td>
    <td>You close the last one</td>
    <td>You reopen one</td>
  </tr>
</table>

He is a bead, and the hole is his mouth. If your system asks for less motion, he
keeps still.

## On your phone

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/readme/phones-dark.webp">
    <img src="media/readme/phones-light.webp" width="100%" alt="Four phone screens in a row: the board, the list of issues, an open issue and the epics. Each one fits the screen.">
  </picture>
</p>

> [!WARNING]
>
> **There is no login.** Anyone who can reach the port can read, change and
> delete your issues. Only do this on a network you trust, or over a VPN such as
> Tailscale.

1. Start the server so that other devices can reach it. This also restarts one
   that is running.

   ```sh
   bdui restart --host 0.0.0.0
   ```

2. Open `http://<address of your computer>:3000` on the phone.

The board shows one column at a time. Swipe to the next one, or pick it at the
bottom of the screen. Press Froggor to change the workspace.

## Docker

The image contains `bd` 1.4.2 and runs on amd64 and arm64. Start it in your
project folder:

```sh
docker run -d -p 127.0.0.1:3000:3000 -v "$PWD:/workspace" ghcr.io/beyabay/better-beads-ui
```

Then open <http://127.0.0.1:3000>. [Run it in Docker](docs/docker.md) covers the
compose file, Windows and user ids.

## Jira

`bd` can sync with Jira, and the UI adds two actions for it. They appear once
Jira is set up in the workspace.

| Action                      | Where                                       |
| --------------------------- | ------------------------------------------- |
| Get issues from Jira        | In the search, <kbd>Ctrl</kbd> <kbd>K</kbd> |
| Send this one issue to Jira | In the open issue                           |

Set the address and the project with `bd`:

```sh
bd config set jira.url "https://example.atlassian.net"
bd config set jira.project "PROJ"
```

Then start `bdui` with `JIRA_API_TOKEN`, `JIRA_URL` and, for Jira Cloud,
`JIRA_USERNAME` in the environment. Nothing goes to Jira until you press one of
the two.

## Settings

| Option of `bdui start` and `bdui restart` | What it does           |
| ----------------------------------------- | ---------------------- |
| `--open`                                  | Opens the browser      |
| `--host <address>`                        | Address to listen on   |
| `--port <number>`                         | Port to listen on      |
| `-d`, `--debug`                           | Writes more to the log |

`bdui --help` and `bdui --version` work without a command.

<details>
<summary><strong>All environment variables</strong></summary>

<br>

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
[Docker page](docs/docker.md#settings) lists the variables of the compose file.

To see the log of the browser, run `localStorage.debug = 'better-beads-ui:*'` in
its console and reload the page.

</details>

## How it works

```mermaid
flowchart LR
    browser["Browser on your<br>computer or phone"] <-->|live updates| server["bdui<br>a Node server"]
    server -->|runs| bd["bd"]
    bd <--> data[("Beads database")]
    agent["Agents and<br>your terminal"] -->|bd| data
    data -.->|a change was written| server
```

The server reads and writes only through `bd`, so your data stays in Beads and
every rule of `bd` applies. It watches the database, and after a change it sends
the browser what is different. The page loads nothing from other servers.
[More about the design](docs/architecture.md),
[which versions of Beads work](docs/beads-compatibility.md) and
[how it notices changes](docs/db-watching.md).

## The open issues of the original

beads-ui had 25 open issues when we started, on 2026-12-29. We went through all
of them. 19 are solved here, and one is solved in part.

<details>
<summary><strong>All 25, one by one</strong></summary>

<br>

| Issue                                                  | What people asked for                                               | Here                                                                                                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#125](https://github.com/mantoni/beads-ui/issues/125) | Do not open the first epic by itself                                | Epics start closed, and the page remembers which ones you open                                                                                                             |
| [#122](https://github.com/mantoni/beads-ui/issues/122) | Open an issue in a named workspace from a link, and filter by label | Both, from pull requests [#128](https://github.com/mantoni/beads-ui/pull/128) and [#129](https://github.com/mantoni/beads-ui/pull/129)                                     |
| [#119](https://github.com/mantoni/beads-ui/issues/119) | A page that works on a phone                                        | New layout for phones and tablets                                                                                                                                          |
| [#114](https://github.com/mantoni/beads-ui/issues/114) | `bdui start` prints the wrong port                                  | It prints the port the server really uses                                                                                                                                  |
| [#113](https://github.com/mantoni/beads-ui/issues/113) | Every call to `bd` fails on Windows                                 | It starts the `bd` that npm installs                                                                                                                                       |
| [#107](https://github.com/mantoni/beads-ui/issues/107) | Docker                                                              | An image for amd64 and arm64, and a compose file                                                                                                                           |
| [#106](https://github.com/mantoni/beads-ui/issues/106) | Breaks silently with older versions of `bd`                         | It leaves out options your `bd` does not know, and says so when your `bd` is too old                                                                                       |
| [#101](https://github.com/mantoni/beads-ui/issues/101) | An open issue makes other tools rebuild all the time                | Reading uses `--readonly`, which leaves `last-touched` alone                                                                                                               |
| [#98](https://github.com/mantoni/beads-ui/issues/98)   | The list fails although `bd` works in the terminal                  | On Windows it looks for `bd` the way the terminal does                                                                                                                     |
| [#78](https://github.com/mantoni/beads-ui/issues/78)   | The UI and other programs block each other                          | It waits for the lock, and it refreshes only after a real change                                                                                                           |
| [#77](https://github.com/mantoni/beads-ui/issues/77)   | Worktrees of one project all have the same name                     | The parent folder tells them apart, and the branch is shown                                                                                                                |
| [#68](https://github.com/mantoni/beads-ui/issues/68)   | The board fails with "unknown flag"                                 | Solved together with [#106](https://github.com/mantoni/beads-ui/issues/106)                                                                                                |
| [#66](https://github.com/mantoni/beads-ui/issues/66)   | Get issues from Jira                                                | In the search                                                                                                                                                              |
| [#65](https://github.com/mantoni/beads-ui/issues/65)   | Send one issue to Jira                                              | A button in the issue                                                                                                                                                      |
| [#58](https://github.com/mantoni/beads-ui/issues/58)   | Lists end early, and closed issues are missing                      | Every list is complete, and "Everything" shows closed issues too                                                                                                           |
| [#57](https://github.com/mantoni/beads-ui/issues/57)   | Long ids cover other columns                                        | Long ids stay in their column                                                                                                                                              |
| [#49](https://github.com/mantoni/beads-ui/issues/49)   | Show the status of linked issues                                    | From pull request [#117](https://github.com/mantoni/beads-ui/pull/117)                                                                                                     |
| [#48](https://github.com/mantoni/beads-ui/issues/48)   | Show labels and due dates                                           | You choose which ones to show                                                                                                                                              |
| [#36](https://github.com/mantoni/beads-ui/issues/36)   | An icon                                                             | A new one, for the browser tab and the home screen                                                                                                                         |
| [#38](https://github.com/mantoni/beads-ui/issues/38)   | Filter the epics                                                    | In part. You can search and filter by label and person, which looks at the issues of an epic too, and finished epics are last. An open epic still lists its closed issues. |
| [#42](https://github.com/mantoni/beads-ui/issues/42)   | Show when an issue was created and closed                           | The original has it since 0.12.4                                                                                                                                           |
| [#26](https://github.com/mantoni/beads-ui/issues/26)   | The list stays empty with `BEADS_DB`                                | We could not reproduce it. A list that fails now says why.                                                                                                                 |
| [#103](https://github.com/mantoni/beads-ui/issues/103) | Deleted issues stay on the screen                                   | We could not reproduce it with `bd` 1.4.2                                                                                                                                  |
| [#124](https://github.com/mantoni/beads-ui/issues/124) | Token objects pile up in the Windows kernel                         | We could not reproduce it                                                                                                                                                  |
| [#41](https://github.com/mantoni/beads-ui/issues/41)   | Edit and delete comments                                            | Not possible yet, because `bd` has no command for it                                                                                                                       |

</details>

## Thank you

These people sent pull requests to the original that were still open. Their
commits are part of this project under their own names.

| Pull request                                         | Author                                                          | What it does                                                     |
| ---------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| [#132](https://github.com/mantoni/beads-ui/pull/132) | [Jay Howard](https://github.com/mistahoward)                    | Refreshes only when the Dolt database changed                    |
| [#131](https://github.com/mantoni/beads-ui/pull/131) | [John Kosinski](https://github.com/jrkosinski)                  | Sorts the Issues list by any column                              |
| [#129](https://github.com/mantoni/beads-ui/pull/129) | [John Kosinski](https://github.com/jrkosinski)                  | Filters every view by label                                      |
| [#128](https://github.com/mantoni/beads-ui/pull/128) | [Bradley Mankoff](https://github.com/bradley-mankoff)           | Opens an issue in the workspace named in the link                |
| [#127](https://github.com/mantoni/beads-ui/pull/127) | [manish mukherjee](https://github.com/manishie)                 | Reloads a list when the workspace changed while it loaded        |
| [#126](https://github.com/mantoni/beads-ui/pull/126) | [manish mukherjee](https://github.com/manishie)                 | Supports your own statuses                                       |
| [#118](https://github.com/mantoni/beads-ui/pull/118) | [Alexey Samoylov](https://github.com/metalagman)                | Supports every issue type of Beads, and tests with the real `bd` |
| [#117](https://github.com/mantoni/beads-ui/pull/117) | [chickeninfridge-blip](https://github.com/chickeninfridge-blip) | Shows the status of linked issues                                |
| [#112](https://github.com/mantoni/beads-ui/pull/112) | [Garen Torikian](https://github.com/gjtorikian)                 | Shows which agent holds an issue                                 |
| [#95](https://github.com/mantoni/beads-ui/pull/95)   | [Chirayu Krishnappa](https://github.com/chirayuk)               | Follows the XDG folders for the list of workspaces               |
| [#80](https://github.com/mantoni/beads-ui/pull/80)   | [Andrew Orobator](https://github.com/AOrobator)                 | Works below a path such as `/beads/`                             |

<details>
<summary><strong>Pull requests that gave us ideas</strong></summary>

<br>

We solved these in our own way, sometimes only in part.

| Pull request                                                                                                                                                                                                     | Author                                                                                                                                  | Idea                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| [#32](https://github.com/mantoni/beads-ui/pull/32), [#81](https://github.com/mantoni/beads-ui/pull/81), [#85](https://github.com/mantoni/beads-ui/pull/85), [#123](https://github.com/mantoni/beads-ui/pull/123) | [Ofer Shaal](https://github.com/shaal), [Andrew Orobator](https://github.com/AOrobator), [Mustafeez Shaikh](https://github.com/Musa-04) | A layout for phones, with columns you swipe            |
| [#104](https://github.com/mantoni/beads-ui/pull/104), [#115](https://github.com/mantoni/beads-ui/pull/115)                                                                                                       | [Daniel Weinstein](https://github.com/ShopFloor-Solutions), [Ryan Skow](https://github.com/ajilus-skow)                                 | Long ids that stay in their column                     |
| [#105](https://github.com/mantoni/beads-ui/pull/105)                                                                                                                                                             | [James Lau](https://github.com/jmslau)                                                                                                  | Columns for the creation date and the last change      |
| [#102](https://github.com/mantoni/beads-ui/pull/102)                                                                                                                                                             | [James Lau](https://github.com/jmslau)                                                                                                  | A search for epics                                     |
| [#33](https://github.com/mantoni/beads-ui/pull/33)                                                                                                                                                               | [Ofer Shaal](https://github.com/shaal)                                                                                                  | One search for all issues                              |
| [#31](https://github.com/mantoni/beads-ui/pull/31)                                                                                                                                                               | [Jarred Kenny](https://github.com/jarredkenny)                                                                                          | An epic filter for the board                           |
| [#51](https://github.com/mantoni/beads-ui/pull/51)                                                                                                                                                               | [Houston Searcy](https://github.com/hsearcy)                                                                                            | An assignee filter for the board                       |
| [#84](https://github.com/mantoni/beads-ui/pull/84)                                                                                                                                                               | [Andrew Orobator](https://github.com/AOrobator)                                                                                         | Comments that stay during live updates                 |
| [#82](https://github.com/mantoni/beads-ui/pull/82)                                                                                                                                                               | [Andrew Orobator](https://github.com/AOrobator)                                                                                         | Watching the Dolt database and not the files around it |
| [#108](https://github.com/mantoni/beads-ui/pull/108)                                                                                                                                                             | [StandAloneComplex](https://github.com/s-a-c)                                                                                           | Starting the `bd.cmd` of npm on Windows                |
| [#130](https://github.com/mantoni/beads-ui/pull/130)                                                                                                                                                             | [John Kosinski](https://github.com/jrkosinski)                                                                                          | An icon in the browser tab                             |

Not here yet are the dependency graph of
[#4](https://github.com/mantoni/beads-ui/pull/4) and
[#18](https://github.com/mantoni/beads-ui/pull/18) by
[Nikolai Prokoschenko](https://github.com/rassie) and
[Ofer Shaal](https://github.com/shaal), the epics inside the Issues list of
[#89](https://github.com/mantoni/beads-ui/pull/89) by
[inconceivablelabs](https://github.com/inconceivablelabs), and the resizable
columns of [#102](https://github.com/mantoni/beads-ui/pull/102).

</details>

## Contribute

Start with [CONTRIBUTING.md](CONTRIBUTING.md). AI agents start with
[AGENTS.md](AGENTS.md). Report security problems as [SECURITY.md](SECURITY.md)
describes. [CHANGES.md](CHANGES.md) says what is new.

## Credit and licence

Maximilian Antoni wrote [beads-ui](https://github.com/mantoni/beads-ui) together
with its contributors. This project would not exist without their work. The font
is Gabarito, under the SIL Open Font License in [app/fonts](app/fonts).

Better Beads UI is a separate project. The makers of Beads and beads-ui neither
run nor support it.

[MIT licence](LICENSE)
