/**
 * @import { CatalogIssue } from '../data/catalog.js'
 */
import { html, render } from 'lit-html';
import { statusBadge, typeBadge } from '../utils/badges.js';
import { closeDialog, closeOnBackdrop, openDialog } from '../utils/dialog.js';
import { icon } from '../utils/icons.js';
import { isDoneStatus } from '../utils/status.js';

const LIST_ID = 'palette-issues';

const MAX_ISSUES = 30;

/**
 * @typedef {{ title: string, hint?: string, glyph: Parameters<typeof icon>[0], run: () => void }} Command
 */

/**
 * How well an issue fits the words of a search: lower is better, and null is
 * no match. An id or a title that starts with a word beats one that holds it,
 * and open work beats finished work.
 *
 * @param {CatalogIssue & { description?: string }} issue
 * @param {string[]} words
 * @returns {number | null}
 */
export function scoreIssue(issue, words) {
  const id = issue.id.toLowerCase();
  const title = (issue.title || '').toLowerCase();
  const rest = [issue.assignee, issue.description, ...(issue.labels || [])]
    .join('\n')
    .toLowerCase();
  let score = isDoneStatus(issue.status || '') ? 4 : 0;
  for (const word of words) {
    if (id === word || id.endsWith(`-${word}`)) {
      score += 0;
    } else if (title.startsWith(word) || title.includes(` ${word}`)) {
      score += 1;
    } else if (title.includes(word) || id.includes(word)) {
      score += 2;
    } else if (rest.includes(word)) {
      score += 6;
    } else {
      return null;
    }
  }
  return score;
}

/**
 * Create the search that opens over any view. It finds every issue, closed
 * ones too, and runs commands.
 *
 * @param {HTMLElement} mount_element
 * @param {{
 *   issue_stores: any,
 *   subscribeList: (client_id: string, spec: { type: string, params?: Record<string, string|number|boolean> }) => Promise<() => Promise<void>>,
 *   gotoIssue: (id: string) => void,
 *   getCommands: () => Command[]
 * }} options
 */
export function createPalette(
  mount_element,
  { issue_stores, subscribeList, gotoIssue, getCommands }
) {
  const dialog = document.createElement('dialog');
  dialog.id = 'palette';
  dialog.setAttribute('aria-label', 'Search');
  mount_element.appendChild(dialog);

  let query = '';
  let active = 0;
  /** @type {null | Promise<(() => Promise<void>) | null>} */
  let subscription = null;

  function words() {
    return query.toLowerCase().split(/\s+/).filter(Boolean);
  }

  /**
   * @returns {{ issues: CatalogIssue[], commands: Command[] }}
   */
  function results() {
    const terms = words();
    const commands = getCommands().filter((c) =>
      terms.every((word) => c.title.toLowerCase().includes(word))
    );
    if (terms.length === 0) {
      return { issues: [], commands };
    }
    /** @type {CatalogIssue[]} */
    const all = issue_stores.getStore(LIST_ID)?.hasSnapshot()
      ? issue_stores.snapshotFor(LIST_ID)
      : issue_stores.snapshotFor('catalog');
    const scored = all.flatMap((issue) => {
      const score = scoreIssue(issue, terms);
      return score === null ? [] : [{ issue, score }];
    });
    scored.sort((a, b) => a.score - b.score);
    return {
      issues: scored.slice(0, MAX_ISSUES).map((s) => s.issue),
      commands
    };
  }

  function close() {
    closeDialog(dialog);
  }

  /**
   * @param {number} index
   */
  function run(index) {
    const { issues, commands } = results();
    const issue = issues[index];
    const command = commands[index - issues.length];
    if (issue) {
      close();
      gotoIssue(issue.id);
    } else if (command) {
      close();
      command.run();
    }
  }

  /**
   * @param {number} index
   * @param {unknown} content
   */
  function option(index, content) {
    return html`<li
      id="palette-option-${index}"
      class="palette__option"
      role="option"
      aria-selected=${index === active}
      @pointermove=${() => {
        if (active !== index) {
          active = index;
          doRender();
        }
      }}
      @click=${() => run(index)}
    >
      ${content}
    </li>`;
  }

  function template() {
    const { issues, commands } = results();
    const count = issues.length + commands.length;
    active = Math.max(0, Math.min(active, count - 1));
    return html`<div class="palette__panel">
      <div class="palette__field">
        ${icon('search')}
        <input
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant=${count > 0 ? `palette-option-${active}` : ''}
          aria-label="Search issues and commands"
          placeholder="Search issues and commands"
          autocomplete="off"
          spellcheck="false"
          .value=${query}
          @input=${(/** @type {Event} */ ev) => {
            query = /** @type {HTMLInputElement} */ (ev.currentTarget).value;
            active = 0;
            doRender();
          }}
          @keydown=${onKeydown}
        />
        <button
          type="button"
          class="icon-button"
          aria-label="Close"
          title="Close (Esc)"
          @click=${close}
        >
          ${icon('close')}
        </button>
      </div>
      <ul
        class="palette__list"
        id="palette-list"
        role="listbox"
        aria-label="Results"
      >
        ${issues.map((it, i) =>
          option(
            i,
            html`${typeBadge(it.issue_type)}
              <span class="palette__title">${it.title || '(no title)'}</span>
              <span class="mono palette__id">${it.id}</span>
              ${statusBadge(it.status)}`
          )
        )}
        ${commands.map((c, i) =>
          option(
            issues.length + i,
            html`${icon(c.glyph)}
              <span class="palette__title">${c.title}</span>
              ${c.hint ? html`<kbd>${c.hint}</kbd>` : null}`
          )
        )}
      </ul>
      ${count === 0
        ? html`<p class="palette__empty" role="status">
            No issue has these words. The search looks at ids, titles, labels,
            assignees and descriptions.
          </p>`
        : null}
    </div>`;
  }

  function doRender() {
    if (dialog.open || dialog.hasAttribute('open')) {
      render(template(), dialog);
    }
  }

  /**
   * @param {KeyboardEvent} ev
   */
  function onKeydown(ev) {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      active += ev.key === 'ArrowDown' ? 1 : -1;
      doRender();
      dialog
        .querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      run(active);
    } else if (ev.key === 'Escape') {
      // The first Escape would only empty a search field.
      ev.preventDefault();
      close();
    }
  }

  closeOnBackdrop(dialog, close);
  // The full list is only followed while somebody searches.
  dialog.addEventListener('close', () => {
    void subscription?.then((unsubscribe) => unsubscribe?.()).catch(() => {});
    subscription = null;
    issue_stores.unregister(LIST_ID);
  });
  issue_stores.subscribeFor([LIST_ID, 'catalog'], doRender);

  return {
    open() {
      if (dialog.open) {
        return;
      }
      query = '';
      active = 0;
      openDialog(dialog);
      doRender();
      dialog.querySelector('input')?.focus();
      const spec = { type: 'all-issues', params: { closed: true } };
      issue_stores.register(LIST_ID, spec);
      subscription = subscribeList(LIST_ID, spec).catch(() => null);
    },
    close
  };
}
