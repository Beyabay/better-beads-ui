# Use it with Jira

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
