/**
 * @import { CatalogIssue } from '../data/catalog.js'
 */
import { html, render } from 'lit-html';
import { CATALOG_ID } from '../data/catalog.js';
import { quietWords, statusBead } from '../utils/badges.js';
import { closeDialog, closeOnBackdrop, openDialog } from '../utils/dialog.js';
import { icon } from '../utils/icons.js';
import { isDoneStatus, statusLabel } from '../utils/status.js';

const LIST_ID = 'palette-issues';

const MAX_ISSUES = 30;

/**
 * @typedef {{ title: string, hint?: string, run: () => void }} Command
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
 *   lists: Pick<ReturnType<typeof import('../data/live-lists.js').createLiveLists>, 'sync'>,
 *   gotoIssue: (id: string) => void,
 *   getCommands: () => Command[]
 * }} options
 */
export function createPalette(
  mount_element,
  { issue_stores, lists, gotoIssue, getCommands }
) {
  const dialog = document.createElement('dialog');
  dialog.id = 'palette';
  dialog.setAttribute('aria-label', 'Search');
  mount_element.appendChild(dialog);

  let query = '';
  let active = 0;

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
      : issue_stores.snapshotFor(CATALOG_ID);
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

  /**
   * Closed issues and descriptions can be megabytes, so they are only asked for
   * once somebody searches.
   */
  function followEverything() {
    lists.sync('palette', {
      [LIST_ID]: { type: 'all-issues', params: { closed: true, full: true } }
    });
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
          placeholder="Search"
          autocomplete="off"
          spellcheck="false"
          .value=${query}
          @input=${(/** @type {Event} */ ev) => {
            query = /** @type {HTMLInputElement} */ (ev.currentTarget).value;
            active = 0;
            if (words().length > 0) {
              followEverything();
            }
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
        class="palette__list ${issues.length > 0 ? 'has-issues' : ''}"
        id="palette-list"
        role="listbox"
        aria-label="Results"
      >
        ${issues.map((it, i) =>
          option(
            i,
            html`${statusBead(it.status)}
              <span class="palette__issue">
                <span class="palette__title">${it.title || '(no title)'}</span>
                <span class="palette__words"
                  >${quietWords([
                    it.id,
                    statusLabel(it.status || 'open').toLowerCase(),
                    it.assignee
                  ])}</span
                >
              </span>`
          )
        )}
        ${commands.map((c, i) =>
          option(
            issues.length + i,
            html`<span class="palette__title palette__command">${c.title}</span>
              ${c.hint ? html`<kbd>${c.hint}</kbd>` : null}`
          )
        )}
      </ul>
      ${count === 0
        ? html`<div class="palette__empty" role="status">
            <img src="./froggor/asleep.svg" width="114" height="84" alt="" />
            <p>
              No issue has these words. The search looks at ids, titles, labels,
              assignees and descriptions.
            </p>
          </div>`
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
    if (ev.isComposing) {
      return;
    }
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

  /** On an iPhone the keyboard covers the page instead of shrinking it. */
  function fitAboveKeyboard() {
    const height = window.visualViewport?.height;
    dialog.style.setProperty('--visible-height', height ? `${height}px` : '');
  }

  closeOnBackdrop(dialog, close);
  window.visualViewport?.addEventListener('resize', fitAboveKeyboard);
  dialog.addEventListener('close', () => lists.sync('palette', {}));
  issue_stores.subscribeFor([LIST_ID, CATALOG_ID], doRender);

  return {
    open() {
      if (dialog.open) {
        return;
      }
      query = '';
      active = 0;
      fitAboveKeyboard();
      openDialog(dialog);
      doRender();
      dialog.querySelector('input')?.focus();
    },
    close
  };
}
