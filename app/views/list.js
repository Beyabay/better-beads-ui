/**
 * @import { Status } from '../protocol.js'
 * @import { StatusFilter } from '../utils/status.js'
 * @import { SortColumn, SortSpec } from '../data/sort.js'
 */
import { html, render } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { repeat } from 'lit-html/directives/repeat.js';
import { CATALOG_ID, readCatalog } from '../data/catalog.js';
import { readSaved } from '../data/preferences.js';
import { SORT_COLUMNS, cmpByColumn, cmpClosedDesc } from '../data/sort.js';
import { isLoading } from '../data/subscription-issue-stores.js';
import { createStore } from '../state.js';
import { icon } from '../utils/icons.js';
import { applyFilters } from '../utils/issue-filters.js';
import { ISSUE_TYPES, typeLabel } from '../utils/issue-type.js';
import { issueHashFor } from '../utils/issue-url.js';
import { debug } from '../utils/logging.js';
import { listenForRowKeys } from '../utils/row-keys.js';
import {
  filterableStatuses,
  isDoneStatus,
  statusLabel,
  storedStatuses
} from '../utils/status.js';
import { emptyState, skeletonRows } from './empty-state.js';
import { NO_FILTERS, filterBar, hasFilters } from './filters.js';
import { ROW_COLUMNS, createIssueRowRenderer } from './issue-row.js';

const SORT_STORAGE_KEY = 'beads-ui.list-sort';

/**
 * What the list can be sorted by, and the way it runs at first.
 *
 * @type {readonly { column: SortColumn, label: string, direction: SortSpec['direction'] }[]}
 */
const SORTS = [
  { column: 'priority', label: 'By priority', direction: 'asc' },
  { column: 'updated', label: 'Last changed', direction: 'desc' },
  { column: 'created', label: 'Newest', direction: 'desc' },
  { column: 'status', label: 'By status', direction: 'asc' },
  { column: 'assignee', label: 'By assignee', direction: 'asc' },
  { column: 'title', label: 'By title', direction: 'asc' },
  { column: 'type', label: 'By type', direction: 'asc' },
  { column: 'deps', label: 'By links', direction: 'desc' },
  { column: 'id', label: 'By ID', direction: 'asc' }
];

/** Rows drawn at first, and added each time the end of the list is reached. */
const PAGE_SIZE = 200;

/**
 * Read the remembered sort. Anything unreadable means no sort.
 *
 * @returns {SortSpec | null}
 */
function readStoredSort() {
  const { column, direction } = readSaved(SORT_STORAGE_KEY) || {};
  return SORT_COLUMNS.includes(column) &&
    (direction === 'asc' || direction === 'desc')
    ? { column, direction }
    : null;
}

/**
 * Remember the sort, or forget it when there's none.
 *
 * @param {SortSpec | null} spec
 */
function writeStoredSort(spec) {
  window.localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(spec));
}

/**
 * @typedef {{ id: string, title?: string, status?: Status, priority?: number, issue_type?: string, assignee?: string, labels?: string[] }} Issue
 */

/** @type {readonly { value: StatusFilter[], label: string, hint: string }[]} */
const SCOPES = [
  { value: [], label: 'Open work', hint: 'Everything that is not closed' },
  { value: ['ready'], label: 'Ready to start', hint: 'Nothing blocks it' },
  { value: ['all'], label: 'Everything', hint: 'Closed issues too' }
];

/**
 * Create the Issues list view.
 *
 * @param {HTMLElement} mount_element
 * @param {(type: string, payload?: unknown) => Promise<unknown>} sendFn
 * @param {(hash: string) => void} [navigateFn]
 * @param {ReturnType<typeof createStore>} [app_store]
 * @param {any} [issue_stores]
 * @returns {{ load: () => Promise<void>, destroy: () => void }}
 */
export function createListView(
  mount_element,
  sendFn,
  navigateFn = (hash) => (window.location.hash = hash),
  app_store,
  issue_stores = undefined
) {
  const log = debug('views:list');
  const store = app_store || createStore();
  /** @type {SortSpec | null} */
  let sort_spec = readStoredSort();
  let row_limit = PAGE_SIZE;

  /**
   * @param {string} id
   */
  const hrefFor = (id) => issueHashFor(store.getState().view, id);

  const row_renderer = createIssueRowRenderer({
    hrefFor,
    navigate: (id) => navigateFn(hrefFor(id)),
    send: sendFn,
    requestRender: doRender,
    getSelectedId: () => store.getState().selected_id,
    getDisplay: () => store.getState().display,
    getSortColumn: () => sort_spec?.column,
    isOpen: (id) => readCatalog(issue_stores).get(id) !== undefined
  });

  /**
   * @param {Partial<import('../state.js').Filters>} filters
   */
  function setFilters(filters) {
    row_limit = PAGE_SIZE;
    store.setState({ filters });
    doRender();
  }

  /**
   * Toggle a stored status. Selecting one leaves the scopes: the server
   * answers those with lists of their own.
   *
   * @param {string} status - A built-in or custom status.
   */
  function toggleStatus(status) {
    const picked = storedStatuses(store.getState().filters.status);
    setFilters({ status: toggled(picked, status) });
  }

  /**
   * @param {SortSpec | null} spec
   */
  function setSort(spec) {
    sort_spec = spec;
    log('sort %o', sort_spec);
    writeStoredSort(sort_spec);
    doRender();
  }

  /**
   * Whether the list holds only finished work, which runs newest closed first
   * until somebody picks another order.
   */
  function isDoneList() {
    const statuses = storedStatuses(store.getState().filters.status);
    return statuses.length > 0 && statuses.every((s) => isDoneStatus(s));
  }

  /**
   * The rows left after the filters, in the order to show them.
   *
   * @returns {Issue[]}
   */
  function visibleIssues() {
    /** @type {Issue[]} */
    let rows = issue_stores?.snapshotFor('tab:issues') || [];
    const { filters } = store.getState();
    // Scopes are whole lists from the server, never a test of a single row.
    const statuses = storedStatuses(filters.status);
    if (statuses.length > 0) {
      rows = rows.filter((it) => statuses.includes(String(it.status || '')));
    }
    if (filters.type.length > 0) {
      rows = rows.filter((it) =>
        filters.type.includes(String(it.issue_type || ''))
      );
    }
    const catalog = readCatalog(issue_stores);
    rows = applyFilters(rows, filters, (id) => catalog.get(id)?.parent);
    if (sort_spec) {
      return rows.slice().sort(cmpByColumn(sort_spec));
    }
    if (isDoneList()) {
      return rows.slice().sort(cmpClosedDesc);
    }
    return rows;
  }

  function statusMenu() {
    const { status } = store.getState().filters;
    const scope = SCOPES.find((s) => String(s.value) === String(status));
    const text = scope
      ? scope.label
      : status.length === 1
        ? statusLabel(status[0])
        : `Status (${status.length})`;
    return html`<details
      class="menu filter-dropdown ${status.length > 0 ? 'is-active' : ''}"
    >
      <summary class="filter-dropdown__trigger select-pill">
        <span class="visually-hidden">Status: </span>${text}
        ${icon('chevron_down')}
      </summary>
      <div class="menu__panel filter-dropdown__menu">
        ${SCOPES.map(
          (s) =>
            html`<label
              class="menu__option filter-dropdown__option filter-dropdown__option--scope"
            >
              <input
                type="radio"
                name="list-status-scope"
                .checked=${s === scope}
                @change=${() => setFilters({ status: s.value })}
              />
              <span>${s.label}<small>${s.hint}</small></span>
            </label>`
        )}
        <div class="menu__title filter-dropdown__divider">Only these</div>
        ${filterableStatuses().map(
          (s) =>
            html`<label
              class="menu__option filter-dropdown__option filter-dropdown__option--status"
            >
              <input
                type="checkbox"
                .checked=${status.includes(s)}
                @change=${() => toggleStatus(s)}
              />
              ${statusLabel(s)}
            </label>`
        )}
      </div>
    </details>`;
  }

  function typeMenu() {
    const { type } = store.getState().filters;
    const text =
      type.length === 0
        ? 'Any type'
        : type.length === 1
          ? typeLabel(type[0])
          : `Types (${type.length})`;
    return html`<details
      class="menu filter-dropdown ${type.length > 0 ? 'is-active' : ''}"
    >
      <summary class="filter-dropdown__trigger select-pill">
        <span class="visually-hidden">Type: </span>${text}
        ${icon('chevron_down')}
      </summary>
      <div class="menu__panel filter-dropdown__menu">
        ${ISSUE_TYPES.map(
          (t) =>
            html`<label class="menu__option filter-dropdown__option">
              <input
                type="checkbox"
                .checked=${type.includes(t)}
                @change=${() => setFilters({ type: toggled(type, t) })}
              />
              ${typeLabel(t)}
            </label>`
        )}
      </div>
    </details>`;
  }

  function sortControl() {
    const is_done_list = isDoneList();
    const column = sort_spec?.column ?? (is_done_list ? '' : 'priority');
    const usual = SORTS.find((s) => s.column === column)?.direction;
    const direction = sort_spec?.direction ?? usual;
    return html`<div class="list-sort">
      <span class="select-pill select-pill--quiet">
        <select
          aria-label="Sort by"
          @change=${(/** @type {Event} */ ev) => {
            const { value } = /** @type {HTMLSelectElement} */ (ev.target);
            const picked = SORTS.find((s) => s.column === value);
            setSort(
              picked
                ? { column: picked.column, direction: picked.direction }
                : null
            );
          }}
        >
          ${is_done_list
            ? html`<option value="" .selected=${live(column === '')}>
                Last closed
              </option>`
            : null}
          ${SORTS.map(
            (s) =>
              html`<option
                value=${s.column}
                .selected=${live(s.column === column)}
              >
                ${s.label}
              </option>`
          )}
        </select>
        ${icon('chevron_down')}
      </span>
      ${column === ''
        ? null
        : html`<button
            type="button"
            class="icon-button"
            title="Turn the order around"
            aria-label="Turn the order around"
            @click=${() =>
              setSort({
                column,
                direction: direction === 'desc' ? 'asc' : 'desc'
              })}
          >
            ${icon(direction === usual ? 'arrow_down' : 'arrow_up')}
          </button>`}
    </div>`;
  }

  /**
   * @param {Issue[]} rows
   */
  function tableTemplate(rows) {
    return html`<table
      class="table"
      role="grid"
      aria-label="Issues"
      aria-rowcount=${String(rows.length)}
      aria-colcount=${String(ROW_COLUMNS.length)}
    >
      <thead class="visually-hidden">
        <tr role="row">
          ${ROW_COLUMNS.map(
            ({ label, sorts }) =>
              html`<th role="columnheader" aria-sort=${ariaSortFor(sorts)}>
                ${label}
              </th>`
          )}
        </tr>
      </thead>
      <tbody role="rowgroup">
        ${repeat(rows.slice(0, row_limit), (it) => it.id, row_renderer)}
      </tbody>
    </table>`;
  }

  /**
   * @param {readonly SortColumn[]} columns
   * @returns {'ascending' | 'descending' | 'none'}
   */
  function ariaSortFor(columns) {
    if (!sort_spec || !columns.includes(sort_spec.column)) {
      return 'none';
    }
    return sort_spec.direction === 'asc' ? 'ascending' : 'descending';
  }

  function bodyTemplate(/** @type {Issue[]} */ rows) {
    if (isLoading(issue_stores, 'tab:issues')) {
      return skeletonRows();
    }
    if (rows.length > 0) {
      return html`${tableTemplate(rows)}
      ${rows.length > row_limit
        ? html`<button type="button" class="btn show-more" @click=${showMore}>
            Show ${Math.min(PAGE_SIZE, rows.length - row_limit)} more of
            ${rows.length}
          </button>`
        : null}`;
    }
    return hasFilters(store.getState().filters)
      ? emptyState({
          title: 'Nothing matches these filters',
          text: 'Try fewer filters, or search every issue with Ctrl K.',
          action: 'Clear filters',
          onAction: () => setFilters(NO_FILTERS)
        })
      : emptyState({
          title: 'No open issues',
          text: 'Everything is done, or nothing is planned yet.',
          action: 'New issue',
          onAction: () => document.getElementById('new-issue-btn')?.click()
        });
  }

  function template() {
    const { filters } = store.getState();
    const rows = visibleIssues();
    const is_loading = isLoading(issue_stores, 'tab:issues');
    return html`
      <div class="panel__header">
        ${filterBar({
          store,
          issue_stores,
          count: rows.length,
          extra: html`${statusMenu()} ${typeMenu()}`,
          extra_active:
            Number(filters.status.length > 0) + Number(filters.type.length > 0)
        })}
      </div>
      <div class="view-head">
        <h2 class="view-head__title">
          Issues
          ${is_loading
            ? null
            : html`<span class="view-head__count">${rows.length}</span>`}
        </h2>
        ${rows.length > 1 ? sortControl() : null}
      </div>
      <div
        class="panel__body ${is_loading || rows.length > 0 ? 'sheet' : ''}"
        id="list-root"
      >
        ${bodyTemplate(rows)}
      </div>
    `;
  }

  function showMore() {
    row_limit += PAGE_SIZE;
    doRender();
  }

  // Draw the next rows shortly before the end of the list scrolls into view.
  const end_observer =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              showMore();
            }
          },
          { rootMargin: '600px' }
        )
      : null;

  function doRender() {
    render(template(), mount_element);
    end_observer?.disconnect();
    const more = mount_element.querySelector('.show-more');
    if (more) {
      end_observer?.observe(more);
    }
  }

  doRender();

  listenForRowKeys(mount_element, '#list-root tbody tr', (id) =>
    navigateFn(hrefFor(id))
  );

  const unsubscribe_store = store.subscribe(() => doRender());
  const unsubscribe_lists = issue_stores?.subscribeFor(
    ['tab:issues', CATALOG_ID],
    doRender
  );

  return {
    async load() {
      doRender();
    },
    destroy() {
      end_observer?.disconnect();
      unsubscribe_store();
      unsubscribe_lists?.();
      mount_element.replaceChildren();
    }
  };
}

/**
 * Add a value to a selection, or take it out.
 *
 * @template T
 * @param {readonly T[]} selection
 * @param {T} value
 * @returns {T[]}
 */
function toggled(selection, value) {
  return selection.includes(value)
    ? selection.filter((it) => it !== value)
    : [...selection, value];
}
