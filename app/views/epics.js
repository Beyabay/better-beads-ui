/**
 * @import { CatalogIssue } from '../data/catalog.js'
 */
import { html, render } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { CATALOG_ID, readCatalog } from '../data/catalog.js';
import { readSaved } from '../data/preferences.js';
import { isLoading } from '../data/subscription-issue-stores.js';
import { createStore } from '../state.js';
import { dueChip, labelChip, quietWords, statusBead } from '../utils/badges.js';
import { icon } from '../utils/icons.js';
import { applyFilters } from '../utils/issue-filters.js';
import { issueId } from '../utils/issue-id.js';
import { issueHashFor } from '../utils/issue-url.js';
import { listenForRowKeys } from '../utils/row-keys.js';
import { isDoneStatus, statusLabel } from '../utils/status.js';
import { emptyState, missingList } from './empty-state.js';
import { NO_FILTERS, filterBar, isWide, onWideChange } from './filters.js';
import { ROW_COLUMNS, createIssueRowRenderer } from './issue-row.js';

/**
 * @typedef {CatalogIssue & { priority?: number, due_at?: string, created_at?: number, total_children?: number, closed_children?: number, dependents?: CatalogIssue[] }} Epic
 */

const EXPANDED_KEY = 'beads-ui.epics-expanded';

/**
 * Where a status stands in the counts of an epic. A custom step, such as a review,
 * follows the work in progress.
 *
 * @type {Record<string, number>}
 */
const BEAD_ORDER = {
  in_progress: 0,
  blocked: 2,
  open: 3,
  deferred: 4,
  pinned: 5,
  hooked: 5
};

/**
 * @param {string} status
 */
function beadRank(status) {
  return BEAD_ORDER[status] ?? 1;
}

/**
 * @returns {string[]}
 */
function readExpanded() {
  const ids = readSaved(EXPANDED_KEY);
  return Array.isArray(ids) ? ids.map(String) : [];
}

/**
 * @param {Epic} epic
 */
function progressOf(epic) {
  const children = epic.dependents || [];
  const total = epic.total_children ?? children.length;
  const closed =
    epic.closed_children ??
    children.filter((it) => isDoneStatus(it.status || '')).length;
  return { total, closed };
}

/**
 * Work in progress first, then epics somebody started, then the rest; finished
 * ones last.
 *
 * @param {Epic} epic
 */
function rankOf(epic) {
  if (isDoneStatus(epic.status || '')) {
    return 3;
  }
  if (epic.status === 'in_progress') {
    return 0;
  }
  return progressOf(epic).closed > 0 ? 1 : 2;
}

/**
 * @param {Epic} a
 * @param {Epic} b
 */
function cmpEpics(a, b) {
  return (
    rankOf(a) - rankOf(b) ||
    (a.priority ?? 2) - (b.priority ?? 2) ||
    (a.created_at ?? 0) - (b.created_at ?? 0) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Create the Epics view. An epic opens in place; its children are loaded the
 * first time it does, and it stays open on the next visit.
 *
 * @param {HTMLElement} mount_element
 * @param {(type: string, payload?: unknown) => Promise<unknown>} send
 * @param {(id: string) => void} goto_issue
 * @param {Pick<ReturnType<typeof import('../data/live-lists.js').createLiveLists>, 'sync'>} [lists]
 * @param {any} [issue_stores]
 * @param {ReturnType<typeof createStore>} [app_store]
 */
export function createEpicsView(
  mount_element,
  send,
  goto_issue,
  lists = undefined,
  issue_stores = undefined,
  app_store = undefined
) {
  const store = app_store || createStore({ view: 'epics' });
  const expanded = new Set(readExpanded());

  const renderRow = createIssueRowRenderer({
    hrefFor: (id) => issueHashFor('epics', id),
    navigate: (id) => goto_issue(id),
    send,
    requestRender: doRender,
    getDisplay: () => store.getState().display,
    isOpen: (id) => readCatalog(issue_stores).get(id) !== undefined,
    row_class: 'epic-row'
  });

  function doRender() {
    render(template(), mount_element);
  }

  /**
   * @param {CatalogIssue} issue
   */
  function matches(issue) {
    const filters = { ...store.getState().filters, epic: '' };
    return applyFilters([issue], filters).length > 0;
  }

  /**
   * @param {string} epic_id
   */
  function openChildren(epic_id) {
    return readCatalog(issue_stores).childrenOf(epic_id);
  }

  function template() {
    /** @type {Epic[]} */
    const all = issue_stores?.snapshotFor?.('tab:epics') || [];
    const epics = all
      .filter((epic) => matches(epic) || openChildren(epic.id).some(matches))
      .sort(cmpEpics);
    const is_loading = isLoading(issue_stores, 'tab:epics');
    const is_wide = isWide();
    const bar = filterBar({
      store,
      issue_stores,
      count: epics.length,
      noun: 'epic',
      with_epic: false,
      search_label: 'Filter epics'
    });
    return html`
      ${is_wide ? null : html`<div class="panel__header">${bar}</div>`}
      <div class="view-head">
        <h2 class="view-head__title">
          Epics
          ${is_loading
            ? null
            : html`<span class="view-head__count">${epics.length}</span>`}
        </h2>
        ${is_wide ? bar : null}
      </div>
      <div class="panel__body epics-list">
        ${bodyTemplate(epics, all.length > 0)}
      </div>
    `;
  }

  /**
   * @param {Epic[]} epics - The ones that match the filters.
   * @param {boolean} has_epics
   */
  function bodyTemplate(epics, has_epics) {
    if (isLoading(issue_stores, 'tab:epics')) {
      return html`<div class="sheet">
        ${missingList(issue_stores, ['tab:epics'], 5)}
      </div>`;
    }
    if (epics.length > 0) {
      return repeat(epics, (epic) => epic.id, epicTemplate);
    }
    return has_epics
      ? emptyState({
          title: 'No epic matches these filters',
          text: 'No open issue in an epic does either.',
          action: 'Clear filters',
          onAction: () => store.setState({ filters: NO_FILTERS })
        })
      : emptyState({
          title: 'No epics yet',
          text: 'An epic groups issues that ship together. Create an issue of the type Epic, then give others that parent.',
          action: 'New issue',
          onAction: () => document.getElementById('new-issue-btn')?.click()
        });
  }

  /**
   * How many issues of an epic have each status, in the order the work moves:
   * closed first, then what is being done, then the rest.
   *
   * @param {Epic} epic
   */
  function countsTemplate(epic) {
    const { total, closed } = progressOf(epic);
    /** @type {Map<string, number>} */
    const counts = new Map();
    const open = openChildren(epic.id);
    for (let i = 0; i < total - closed; i++) {
      const status = open[i]?.status || 'open';
      counts.set(status, (counts.get(status) || 0) + 1);
    }
    const parts = [...counts].sort(([a], [b]) => beadRank(a) - beadRank(b));
    if (closed > 0) {
      parts.unshift(['closed', closed]);
    }
    return parts.map(
      ([status, count]) =>
        html`<span class="epic-count" title="${count} ${statusLabel(status)}"
          >${statusBead(status)}${count}<span class="visually-hidden">
            ${statusLabel(status)}</span
          ></span
        >`
    );
  }

  /**
   * @param {Epic} epic
   */
  function epicTemplate(epic) {
    const is_open = expanded.has(epic.id);
    const { display } = store.getState();
    const title = epic.title || '(no title)';
    const children_id = `epic-children-${epic.id}`;
    const { total } = progressOf(epic);
    return html`
      <section
        class="epic-group sheet ${isDoneStatus(epic.status || '')
          ? 'is-done'
          : ''}"
        data-epic-id=${epic.id}
      >
        <div
          class="epic-header"
          @click=${(/** @type {MouseEvent} */ ev) => onHeaderClick(ev, epic.id)}
        >
          <div class="epic-header__main">
            <h3>
              <a
                class="epic-header__title"
                data-issue-id=${epic.id}
                href=${issueHashFor('epics', epic.id)}
                >${title}</a
              >
            </h3>
            <div class="epic-header__line">
              ${countsTemplate(epic)}
              <span>
                ${quietWords([
                  total === 0 ? 'no issues yet' : null,
                  epic.priority === 0 ? 'critical' : null,
                  display.due ? dueChip(epic) : null,
                  epic.assignee,
                  ...(display.labels
                    ? (epic.labels || []).map((label) => labelChip(label))
                    : [])
                ])}
              </span>
            </div>
          </div>
          ${issueId(epic.id)}
          <button
            type="button"
            class="icon-button epic-header__toggle"
            aria-expanded=${is_open}
            aria-controls=${children_id}
            aria-label="${is_open ? 'Hide' : 'Show'} the issues of ${title}"
            @click=${() => toggle(epic.id)}
          >
            ${icon('chevron_down')}
          </button>
        </div>
        ${is_open
          ? html`<div class="epic-children" id=${children_id}>
              ${childrenTemplate(epic)}
            </div>`
          : null}
      </section>
    `;
  }

  /**
   * The issues of an epic: all of them when the epic itself matches the filters.
   *
   * @param {Epic} epic
   */
  function childrenTemplate(epic) {
    const epic_id = epic.id;
    if (isLoading(issue_stores, `epic:${epic_id}`)) {
      return missingList(issue_stores, [`epic:${epic_id}`], 3);
    }
    /** @type {CatalogIssue[]} */
    const all = issue_stores?.snapshotFor(`epic:${epic_id}`) || [];
    const children = matches(epic) ? all : all.filter(matches);
    if (children.length === 0) {
      return html`<p class="muted epic-children__empty">No issues found</p>`;
    }
    return html`<table
      class="table"
      role="grid"
      aria-label="Issues of ${epic_id}"
    >
      <thead class="visually-hidden">
        <tr role="row">
          ${ROW_COLUMNS.map(
            (c) => html`<th role="columnheader">${c.label}</th>`
          )}
        </tr>
      </thead>
      <tbody role="rowgroup">
        ${repeat(children, (it) => it.id, renderRow)}
      </tbody>
    </table>`;
  }

  /**
   * The whole header opens the epic in place; its title opens the epic itself.
   *
   * @param {MouseEvent} ev
   * @param {string} epic_id
   */
  function onHeaderClick(ev, epic_id) {
    const target = /** @type {HTMLElement} */ (ev.target);
    if (!target.closest('a, button')) {
      toggle(epic_id);
    }
  }

  /**
   * @param {string} epic_id
   */
  function toggle(epic_id) {
    if (expanded.has(epic_id)) {
      expanded.delete(epic_id);
    } else {
      expanded.add(epic_id);
    }
    window.localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
    syncChildren();
    doRender();
  }

  /** Follow the children of the epics that are listed and expanded. */
  function syncChildren() {
    /** @type {Epic[]} */
    const epics = issue_stores?.snapshotFor('tab:epics') || [];
    const open = epics.filter(({ id }) => expanded.has(id));
    lists?.sync(
      'epics',
      Object.fromEntries(
        open.map(({ id }) => [
          `epic:${id}`,
          { type: 'all-issues', params: { closed: true, parent: id } }
        ])
      )
    );
  }

  onWideChange(doRender);

  listenForRowKeys(
    mount_element,
    '.epic-header, .epic-children tbody tr',
    goto_issue
  );

  issue_stores?.subscribe((/** @type {string} */ client_id) => {
    if (client_id === 'tab:epics') {
      syncChildren();
    }
    if (
      client_id === 'tab:epics' ||
      client_id === CATALOG_ID ||
      client_id.startsWith('epic:')
    ) {
      doRender();
    }
  });
  store.subscribe((s) => {
    if (s.view === 'epics') {
      doRender();
    }
  });

  return {
    load() {
      syncChildren();
      doRender();
    },
    /** Leave the view: stop following the children of expanded epics. */
    leave() {
      lists?.sync('epics', {});
    }
  };
}
