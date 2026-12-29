/**
 * @import { Status } from '../protocol.js'
 * @import { StatusFilter } from '../utils/status.js'
 * @import { SortColumn, SortSpec } from '../data/sort.js'
 */
import { html, render } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { readCatalog } from '../data/catalog.js';
import { createListSelectors } from '../data/list-selectors.js';
import { createDataLayer } from '../data/providers.js';
import { SORT_COLUMNS, cmpByColumn, cmpClosedDesc } from '../data/sort.js';
import { isLoading } from '../data/subscription-issue-stores.js';
import { createStore } from '../state.js';
import { errorText } from '../utils/errors.js';
import { icon } from '../utils/icons.js';
import { applyFilters } from '../utils/issue-filters.js';
import { ISSUE_TYPES, typeLabel } from '../utils/issue-type.js';
import { issueHashFor } from '../utils/issue-url.js';
import { debug } from '../utils/logging.js';
import {
  filterableStatuses,
  isDoneStatus,
  statusLabel
} from '../utils/status.js';
import { showToast } from '../utils/toast.js';
import { emptyState, skeletonRows } from './empty-state.js';
import { NO_FILTERS, filterBar, filterSelect, hasFilters } from './filters.js';
import { createIssueRowRenderer, rowColumns } from './issue-row.js';

const SORT_STORAGE_KEY = 'beads-ui.list-sort';

/** Rows drawn at first, and added each time the end of the list is reached. */
const PAGE_SIZE = 200;

/** Keys that move between rows, and by how much. */
const ROW_KEYS = new Map([
  ['ArrowDown', 1],
  ['j', 1],
  ['ArrowUp', -1],
  ['k', -1]
]);

/**
 * Read the remembered column sort. Anything unreadable means no sort.
 *
 * @returns {SortSpec | null}
 */
function readStoredSort() {
  try {
    const raw = window.localStorage.getItem(SORT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      SORT_COLUMNS.includes(parsed.column) &&
      (parsed.direction === 'asc' || parsed.direction === 'desc')
    ) {
      return { column: parsed.column, direction: parsed.direction };
    }
  } catch {
    // no storage, or a value written by something else
  }
  return null;
}

/**
 * Remember the column sort, or forget it when there's none.
 *
 * @param {SortSpec | null} spec
 */
function writeStoredSort(spec) {
  try {
    if (spec) {
      window.localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(spec));
    } else {
      window.localStorage.removeItem(SORT_STORAGE_KEY);
    }
  } catch {
    // storage unavailable: the sort lasts until the page reloads
  }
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
  const data = createDataLayer(sendFn);
  const store = app_store || createStore();
  const selectors = issue_stores ? createListSelectors(issue_stores) : null;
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
    onUpdate: updateInline,
    requestRender: doRender,
    getSelectedId: () => store.getState().selected_id,
    getDisplay: () => store.getState().display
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
    setFilters({ status: toggled(storedStatuses(), status) });
  }

  /**
   * The picked statuses, without the scopes `ready` and `all`.
   *
   * @returns {StatusFilter[]}
   */
  function storedStatuses() {
    const { status } = store.getState().filters;
    return status.filter((s) => s !== 'ready' && s !== 'all');
  }

  /**
   * Step a column's sort: ascending, then descending, then back to the
   * default order. A different column starts again at ascending.
   *
   * @param {SortColumn} column
   */
  function cycleSort(column) {
    if (!sort_spec || sort_spec.column !== column) {
      setSort({ column, direction: 'asc' });
    } else if (sort_spec.direction === 'asc') {
      setSort({ column, direction: 'desc' });
    } else {
      setSort(null);
    }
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
   * The aria-sort value of a column's header.
   *
   * @param {SortColumn} column
   * @returns {'ascending' | 'descending' | 'none'}
   */
  function ariaSortFor(column) {
    if (!sort_spec || sort_spec.column !== column) return 'none';
    return sort_spec.direction === 'asc' ? 'ascending' : 'descending';
  }

  /**
   * The rows left after the filters, in the order to show them.
   *
   * @returns {Issue[]}
   */
  function visibleIssues() {
    /** @type {Issue[]} */
    let rows = selectors
      ? /** @type {any} */ (selectors.selectIssuesFor('tab:issues'))
      : [];
    const { filters } = store.getState();
    // Scopes are whole lists from the server, never a test of a single row.
    const statuses = storedStatuses();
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
    // A column the person picked wins. Without one, a finished-only list runs
    // newest closed first and every other list keeps the store's order.
    if (sort_spec) {
      return rows.slice().sort(cmpByColumn(sort_spec));
    }
    if (statuses.length > 0 && statuses.every((s) => isDoneStatus(s))) {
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

  /** On a phone the table has no header to sort by. */
  function sortSelect() {
    return filterSelect({
      name: 'sort',
      any: 'By priority',
      title: 'Sort by',
      value: sort_spec ? `${sort_spec.column}:${sort_spec.direction}` : '',
      options: [
        { value: 'updated:desc', text: 'Last changed' },
        { value: 'created:desc', text: 'Newest' },
        { value: 'status:asc', text: 'By status' },
        { value: 'assignee:asc', text: 'By assignee' },
        { value: 'title:asc', text: 'By title' }
      ],
      onPick(value) {
        const [column, direction] = value.split(':');
        setSort(
          value
            ? /** @type {SortSpec} */ (
                /** @type {unknown} */ ({ column, direction })
              )
            : null
        );
      }
    });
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

  /**
   * @param {Issue[]} rows
   */
  function tableTemplate(rows) {
    const columns = rowColumns(store.getState().display);
    return html`<table
      class="table"
      role="grid"
      aria-label="Issues"
      aria-rowcount=${String(rows.length)}
      aria-colcount=${String(columns.length)}
    >
      <colgroup>
        ${columns.map((c) => html`<col class="col-${c.column}" />`)}
      </colgroup>
      <thead>
        <tr role="row">
          ${columns.map((c) => {
            const direction = ariaSortFor(c.column);
            return html`<th role="columnheader" aria-sort=${direction}>
              <button
                type="button"
                class="sort-header"
                title="Sort by ${c.label.toLowerCase()}"
                @click=${() => cycleSort(c.column)}
              >
                ${c.label}
                ${direction === 'none'
                  ? null
                  : icon(direction === 'ascending' ? 'arrow_up' : 'arrow_down')}
              </button>
            </th>`;
          })}
        </tr>
      </thead>
      <tbody role="rowgroup">
        ${repeat(rows.slice(0, row_limit), (it) => it.id, row_renderer)}
      </tbody>
    </table>`;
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
    return html`
      <div class="panel__header">
        ${filterBar({
          store,
          issue_stores,
          count: rows.length,
          extra: html`${statusMenu()} ${typeMenu()} ${sortSelect()}`,
          extra_active:
            Number(filters.status.length > 0) + Number(filters.type.length > 0)
        })}
      </div>
      <div class="panel__body" id="list-root">${bodyTemplate(rows)}</div>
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

  /**
   * @param {string} id
   * @param {{ [k: string]: any }} patch
   */
  async function updateInline(id, patch) {
    try {
      await data.updateIssue({ id, ...patch });
    } catch (err) {
      log('update failed: %o', err);
      showToast(errorText(err, 'The change was not saved'), 'error');
      doRender();
    }
  }

  /**
   * Move the keyboard focus by rows. From a control inside a cell it goes to
   * the same control of the other row.
   *
   * @param {HTMLElement} from
   * @param {number} step
   */
  function moveFocus(from, step) {
    const rows = Array.from(
      /** @type {NodeListOf<HTMLTableRowElement>} */ (
        mount_element.querySelectorAll('#list-root tbody tr')
      )
    );
    const row = /** @type {HTMLTableRowElement | null} */ (
      from.closest('#list-root tbody tr')
    );
    const next =
      rows[row ? rows.indexOf(row) + step : step > 0 ? 0 : rows.length - 1];
    if (!next) {
      return;
    }
    const cell = from.closest('td');
    const control = cell
      ? /** @type {HTMLElement | null} */ (
          next.cells[cell.cellIndex]?.querySelector('a, button, select')
        )
      : null;
    (control || next).focus();
  }

  mount_element.addEventListener('keydown', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    const step = ROW_KEYS.get(ev.key);
    if (target.closest('input, select, textarea, thead, .filters')) {
      return;
    }
    if (step && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      moveFocus(target, step);
    } else if (ev.key === 'Enter' && target.matches('tr[data-issue-id]')) {
      ev.preventDefault();
      navigateFn(hrefFor(target.dataset.issueId || ''));
    }
  });

  const unsubscribe_store = store.subscribe(() => doRender());
  const unsubscribe_lists = selectors?.subscribe(
    () => doRender(),
    ['tab:issues', 'catalog']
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
