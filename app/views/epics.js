/**
 * @import { CatalogIssue } from '../data/catalog.js'
 */
import { html, render } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { readCatalog } from '../data/catalog.js';
import { createListSelectors } from '../data/list-selectors.js';
import { isLoading } from '../data/subscription-issue-stores.js';
import { createStore } from '../state.js';
import {
  avatar,
  dueChip,
  labelChip,
  priorityBadge,
  statusBead
} from '../utils/badges.js';
import { errorText } from '../utils/errors.js';
import { bead, icon } from '../utils/icons.js';
import { applyFilters } from '../utils/issue-filters.js';
import { issueId } from '../utils/issue-id.js';
import { issueHashFor } from '../utils/issue-url.js';
import { debug } from '../utils/logging.js';
import { isDoneStatus } from '../utils/status.js';
import { showToast } from '../utils/toast.js';
import { emptyState, skeletonRows } from './empty-state.js';
import { NO_FILTERS, filterBar } from './filters.js';
import { createIssueRowRenderer, rowColumns } from './issue-row.js';

/**
 * @typedef {CatalogIssue & { priority?: number, due_at?: string, created_at?: number, total_children?: number, closed_children?: number, dependents?: CatalogIssue[] }} Epic
 */

const EXPANDED_KEY = 'beads-ui.epics-expanded';

/** More beads than this no longer fit on a thread. */
const MAX_BEADS = 24;

/**
 * @returns {string[]}
 */
function readExpanded() {
  try {
    const ids = JSON.parse(window.localStorage.getItem(EXPANDED_KEY) || '[]');
    return Array.isArray(ids) ? ids.map(String) : [];
  } catch {
    return [];
  }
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
 * @param {{ updateIssue: (input: any) => Promise<any> }} data
 * @param {(id: string) => void} goto_issue
 * @param {{ subscribeList: (client_id: string, spec: { type: string, params?: Record<string, string|number|boolean> }) => Promise<() => Promise<void>> }} [subscriptions]
 * @param {any} [issue_stores]
 * @param {ReturnType<typeof createStore>} [app_store]
 */
export function createEpicsView(
  mount_element,
  data,
  goto_issue,
  subscriptions = undefined,
  issue_stores = undefined,
  app_store = undefined
) {
  const log = debug('views:epics');
  const store = app_store || createStore({ view: 'epics' });
  const selectors = issue_stores ? createListSelectors(issue_stores) : null;
  const expanded = new Set(readExpanded());
  /** @type {Map<string, Promise<(() => Promise<void>) | null>>} */
  const child_subscriptions = new Map();

  const renderRow = createIssueRowRenderer({
    hrefFor: (id) => issueHashFor('epics', id),
    navigate: (id) => goto_issue(id),
    onUpdate: updateInline,
    requestRender: doRender,
    getDisplay: () => store.getState().display,
    row_class: 'epic-row'
  });

  function doRender() {
    render(template(), mount_element);
  }

  function template() {
    /** @type {Epic[]} */
    const all = issue_stores?.snapshotFor?.('tab:epics') || [];
    const { filters } = store.getState();
    const epics = applyFilters(all, { ...filters, epic: '' }).sort(cmpEpics);
    return html`
      <div class="panel__header">
        ${filterBar({
          store,
          issue_stores,
          count: epics.length,
          noun: 'epic',
          with_epic: false,
          search_label: 'Filter epics'
        })}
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
      return skeletonRows(5);
    }
    if (epics.length > 0) {
      return repeat(epics, (epic) => epic.id, epicTemplate);
    }
    return has_epics
      ? emptyState({
          title: 'No epic matches these filters',
          text: 'The filters look at the epics, not at the issues in them.',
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
   * The children of an epic as beads on a thread, in the order the work moves:
   * done, in progress, blocked, open.
   *
   * @param {Epic} epic
   */
  function threadTemplate(epic) {
    const { total, closed } = progressOf(epic);
    if (total === 0) {
      return html`<span class="thread thread--empty muted"
        >No issues yet</span
      >`;
    }
    const label = `${closed} of ${total} done`;
    const open = readCatalog(issue_stores).childrenOf(epic.id);
    /**
     * @param {string} status
     */
    const count = (status) => open.filter((it) => it.status === status).length;
    const in_progress = Math.min(count('in_progress'), total - closed);
    const blocked = Math.min(count('blocked'), total - closed - in_progress);
    const beads = [
      ...Array(closed).fill('done'),
      ...Array(in_progress).fill('in_progress'),
      ...Array(blocked).fill('blocked'),
      ...Array(total - closed - in_progress - blocked).fill('open')
    ];
    return html`<span class="epic-progress" title=${label}>
      ${total <= MAX_BEADS
        ? html`<span class="thread" aria-hidden="true"
            >${beads.map((kind) => bead(kind))}</span
          >`
        : html`<progress
            value=${closed}
            max=${total}
            aria-hidden="true"
          ></progress>`}
      <span class="epic-progress__count">${closed}/${total}</span>
    </span>`;
  }

  /**
   * @param {Epic} epic
   */
  function epicTemplate(epic) {
    const is_open = expanded.has(epic.id);
    const { display } = store.getState();
    const title = epic.title || '(no title)';
    const children_id = `epic-children-${epic.id}`;
    return html`
      <section
        class="epic-group ${isDoneStatus(epic.status || '') ? 'is-done' : ''}"
        data-epic-id=${epic.id}
      >
        <div
          class="epic-header"
          @click=${(/** @type {MouseEvent} */ ev) => onHeaderClick(ev, epic.id)}
        >
          <button
            type="button"
            class="icon-button epic-header__toggle"
            aria-expanded=${is_open}
            aria-controls=${children_id}
            aria-label="${is_open ? 'Hide' : 'Show'} the issues of ${title}"
            @click=${() => toggle(epic.id)}
          >
            ${icon('chevron_right')}
          </button>
          ${statusBead(epic.status)}
          <a
            class="epic-header__title"
            data-issue-id=${epic.id}
            href=${issueHashFor('epics', epic.id)}
            >${title}</a
          >
          <span class="epic-header__meta">
            ${issueId(epic.id)} ${priorityBadge(epic.priority)}
            ${display.due ? dueChip(epic) : null}
            ${display.labels ? (epic.labels || []).map(labelChip) : null}
            ${avatar(epic.assignee)}
          </span>
          ${threadTemplate(epic)}
        </div>
        ${is_open
          ? html`<div class="epic-children" id=${children_id}>
              ${childrenTemplate(epic.id)}
            </div>`
          : null}
      </section>
    `;
  }

  /**
   * @param {string} epic_id
   */
  function childrenTemplate(epic_id) {
    if (isLoading(issue_stores, `epic:${epic_id}`)) {
      return skeletonRows(3);
    }
    const children = selectors ? selectors.selectEpicChildren(epic_id) : [];
    if (children.length === 0) {
      return html`<p class="muted epic-children__empty">No issues found</p>`;
    }
    const columns = rowColumns(store.getState().display);
    return html`<table
      class="table"
      role="grid"
      aria-label="Issues of ${epic_id}"
    >
      <colgroup>
        ${columns.map((c) => html`<col class="col-${c.column}" />`)}
      </colgroup>
      <thead class="visually-hidden">
        <tr role="row">
          ${columns.map((c) => html`<th role="columnheader">${c.label}</th>`)}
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
   * @param {string} id
   * @param {{ [k: string]: any }} patch
   */
  async function updateInline(id, patch) {
    try {
      await data.updateIssue({ id, ...patch });
    } catch (err) {
      log('update failed: %o', err);
      showToast(errorText(err, 'The change was not saved'), 'error');
    }
    doRender();
  }

  /**
   * @param {string} epic_id
   */
  function toggle(epic_id) {
    if (expanded.has(epic_id)) {
      expanded.delete(epic_id);
      unsubscribeChildren(epic_id);
    } else {
      expanded.add(epic_id);
      subscribeChildren(epic_id);
    }
    window.localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
    doRender();
  }

  /**
   * An expanded epic is a list of its own. The store comes first, to catch the
   * first snapshot.
   *
   * @param {string} epic_id
   */
  function subscribeChildren(epic_id) {
    if (!subscriptions || child_subscriptions.has(epic_id)) {
      return;
    }
    const client_id = `epic:${epic_id}`;
    const spec = {
      type: 'all-issues',
      params: { closed: true, parent: epic_id }
    };
    issue_stores?.register?.(client_id, spec);
    child_subscriptions.set(
      epic_id,
      subscriptions.subscribeList(client_id, spec).catch((err) => {
        log('subscribe children of %s failed: %o', epic_id, err);
        return null;
      })
    );
  }

  /**
   * @param {string} epic_id
   */
  function unsubscribeChildren(epic_id) {
    const subscription = child_subscriptions.get(epic_id);
    if (!subscription) {
      return;
    }
    child_subscriptions.delete(epic_id);
    void subscription.then((unsubscribe) => unsubscribe?.()).catch(() => {});
    issue_stores?.unregister?.(`epic:${epic_id}`);
  }

  /**
   * Load the children of the epics that are listed and expanded.
   */
  function syncChildren() {
    /** @type {Epic[]} */
    const epics = issue_stores?.snapshotFor?.('tab:epics') || [];
    for (const { id } of epics) {
      if (expanded.has(id)) {
        subscribeChildren(id);
      }
    }
  }

  selectors?.subscribe((client_id) => {
    const is_child_list = client_id?.startsWith('epic:');
    if (is_child_list && !expanded.has(client_id?.slice(5) || '')) {
      return;
    }
    if (!client_id || client_id === 'tab:epics') {
      syncChildren();
    }
    doRender();
  });
  store.subscribe((s) => {
    if (s.view === 'epics') {
      doRender();
    }
  });

  return {
    async load() {
      syncChildren();
      doRender();
    },
    /** Leave the view: stop following the children of expanded epics. */
    leave() {
      for (const epic_id of [...child_subscriptions.keys()]) {
        unsubscribeChildren(epic_id);
      }
    }
  };
}
