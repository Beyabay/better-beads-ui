# Agents

## The project

Better Beads UI is a local web board for Beads. `bin/bdui.js` starts the server
in `server/`, which runs the `bd` command and pushes lists to the browser app in
`app/`. [docs/architecture.md](docs/architecture.md) explains the parts.

- The project started as [beads-ui](https://github.com/mantoni/beads-ui) 0.12.6,
  and its history is part of this repository.
- Keep the `beads-ui.*` keys in `localStorage`. They keep the settings of people
  who move from beads-ui.
- Talk to Beads only through the `bd` command, never through its database.

## Work

- Work is tracked in the
  [GitHub issues](https://github.com/Beyabay/better-beads-ui/issues) of this
  repository. There is no Beads database here, and `.beads/` is ignored by git.
- To try the UI, create a workspace with made-up issues outside this folder:
  `node scripts/create-demo.js ../bdui-demo`. Never try changes on real issues.
- Put one logical change in a commit.
- Update the documents that describe what you change.
- Do not edit `CHANGES.md`. It is written when a version is released.

## Coding Standards

- Use **ECMAScript modules**.
- Use `PascalCase` for **classes** and **interfaces**.
- Use `camelCase` for **functions** and **methods**.
- Use `lower_snake_case` for **variables and parameters**.
  - Use `camelCase` for variables referencing functions or callable objects.
  - Use `PascalCase` only for class constructors or imported class symbols.
- Use `UPPER_SNAKE_CASE` for **constants**.
- Use `kebab-case` for **file and directory names**.
- Use `.js` files for all runtime code with JSDoc type annotations (TypeScript
  mode).
- Use `.ts` files **only** for interface and type definitions. These files must
  not contain runtime code or side effects.
- Place a JSDoc type import block at the top of each file when needed:
  ```js
  /**
   * @import { X, Y, Z } from './file.js'
   */
  ```
  Omit this block if the symbol is already defined within the file.
- Add JSDoc to all functions and methods:
  - Declare all parameters with `@param`.
  - Add `@returns` only when the return type is **not self-evident** from the
    code (e.g., complex conditionals, unions, or context-dependent types). Omit
    it when the return value is **clear and unambiguous** from the function body
    or signature.
- If a local variable’s type may change, or is initialized as an empty
  collection (`{}`, `[]`, `new Set()`, `new Map()`), add a `@type` JSDoc
  annotation to specify the intended type. This applies to both `let` and
  `const` when inference is ambiguous.
- Use braces for all control flow statements, even single-line bodies.
- Use optional chaining (`?.`, `??`, etc.) only when a value is **intentionally
  nullable**. Prefer explicit type narrowing to guarantee value safety.

## Unit Testing Standards

- Write short, focused test functions asserting **one specific behavior** each.
- Name tests using **active verbs** that describe behavior, e.g.
  `returns correct value`, `throws on invalid input`, `emits event`,
  `calls handler`. Avoid starting names with “should …”.
- Follow the structure: **setup → execution → assertion**, separating each block
  with a blank line for readability.

  ```js
  const store = createStore();

  const result = store.addItem('x');

  expect(result).toEqual('x');
  ```

- Do not modify implementation code to make tests pass; adjust the test or fix
  the underlying issue instead.

## Before you hand over

- Run `npm run prettier:write` to fix the format.
- Run `npm run all`. It runs eslint, the type checks, the tests and the format
  check.
- Run `npm run test:beads` when you change how the server calls `bd`. It needs
  `bd` 1.3.1 or later and works in temporary folders.
