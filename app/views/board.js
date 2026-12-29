/**
 * @import { AppState } from '../state.js'
 */
import { html, render } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { repeat } from 'lit-html/directives/repeat.js';
import { readCatalog } from '../data/catalog.js';
import { createListSelectors } from '../data/list-selectors.js';
import { cmpClosedDesc, cmpPriorityThenCreated } from '../data/sort.js';
import { isLoading } from '../data/subscription-issue-stores.js';
import { createStore, normalizeClosedFilter } from '../state.js';
import {
  avatar,
  dueChip,
  labelChip,
  priorityBadge,
  statusBead,
  typeBadge
} from '../utils/badges.js';
import { icon } from '../utils/icons.js';
import { applyFilters } from '../utils/issue-filters.js';
import { issueId } from '../utils/issue-id.js';
import { debug } from '../utils/logging.js';
import { openCustomStatuses, statusLabel } from '../utils/status.js';
import { showToast } from '../utils/toast.js';
import {
  hasLiveLease,
  leaseBadge,
  phaseBadge,
  workgraphMeta
} from '../utils/workgraph-badge.js';
import { skeletonRows } from './empty-state.js';
import { filterBar } from './filters.js';

/**
 * @typedef {{
 *   id: string,
 *   title?: string,
 *   status?: string,
 *   priority?: number,
 *   issue_type?: string,
 *   assignee?: string,
 *   parent?: string,
 *   due_at?: string,
 *   created_at?: number,
 *   updated_at?: number,
 *   closed_at?: number,
 *   labels?: string[],
 *   blocked_by?: string[],
 *   metadata?: Record<string, unknown> | null
 * }} IssueLite
 */

/**
 * A column of the board. `status` is what an issue becomes when it is moved
 * there. The Blocked lane also holds issues blocked by a dependency, whose own
 * status is `open`: setting `blocked` is the only move that lands in it.
 *
 * @typedef {{ id: string, title: string, status: string, sources: string[], empty: string }} Lane
 */

const CARD_PAGE_SIZE = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

/** @type {Lane} */
const BLOCKED_LANE = {
  id: 'blocked-col',
  title: 'Blocked',
  status: 'blocked',
  sources: ['tab:board:blocked', 'tab:board:status-blocked'],
  empty: 'Nothing is stuck'
};

/** @type {Lane} */
const READY_LANE = {
  id: 'ready-col',
  title: 'Ready',
  status: 'open',
  sources: ['tab:board:ready'],
  empty: 'Nothing is ready to start'
};

/** @type {Lane} */
const PROGRESS_LANE = {
  id: 'in-progress-col',
  title: 'In progress',
  status: 'in_progress',
  sources: ['tab:board:in-progress'],
  empty: 'Nobody is working on anything'
};

/** @type {Lane} */
const CLOSED_LANE = {
  id: 'closed-col',
  title: 'Closed',
  status: 'closed',
  sources: ['tab:board:closed'],
  empty: 'Nothing was closed in this time'
};

/** @type {readonly { value: string, label: string }[]} */
const CLOSED_OPTIONS = [
  { value: 'today', label: 'Today' },
  { value: '3', label: 'Last 3 days' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' }
];

const BOARD_CLIENT_IDS = [
  ...BLOCKED_LANE.sources,
  ...READY_LANE.sources,
  ...PROGRESS_LANE.sources,
  ...CLOSED_LANE.sources,
  'tab:board:custom',
  'catalog'
];

/**
 * The lanes from left to right. Every open custom status (bd's
 * `status.custom`) gets a lane of its own; a custom `done` one joins Closed.
 *
 * @returns {Lane[]}
 */
function boardLanes() {
  return [
    BLOCKED_LANE,
    READY_LANE,
    PROGRESS_LANE,
    ...openCustomStatuses().map((status) => ({
      id: `status-col-${status}`,
      title: statusLabel(status),
      status,
      sources: ['tab:board:custom'],
      empty: 'Nothing here'
    })),
    CLOSED_LANE
  ];
}

/**
 * The earliest closing time a filter lets through.
 *
 * @param {string} filter
 * @param {Date} now
 */
function closedSince(filter, now) {
  if (filter === 'today') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  }
  return now.getTime() - Number(filter) * DAY_MS;
}

/**
 * Create the Board view. Every lane is computed from the issue stores, so the
 * board follows each push from the server.
 *
 * Open lanes sort by priority, then by age. Closed sorts newest first.
 *
 * @param {HTMLElement} mount_element
 * @param {unknown} _data - Unused (legacy param retained for call-compat)
 * @param {(id: string) => void} gotoIssue - Navigate to issue detail.
 * @param {ReturnType<typeof createStore>} [app_store]
 * @param {any} [issue_stores]
 * @param {(type: string, payload: unknown) => Promise<unknown>} [transport] - Transport function for sending updates
 * @returns {{ load: () => Promise<void>, clear: () => void }}
 */
export function createBoardView(
  mount_element,
  _data,
  gotoIssue,
  app_store,
  issue_stores = undefined,
  transport = undefined
) {
  const log = debug('views:board');
  const store = app_store || createStore();
  const selectors = issue_stores ? createListSelectors(issue_stores) : null;
  /** @type {Map<string, number>} */
  const card_limits = new Map();
  /** @type {Map<string, IssueLite>} */
  let shown_by_id = new Map();

  /**
   * The issues of every lane, before the filters.
   *
   * @param {Lane[]} lanes
   * @returns {Map<string, IssueLite[]>}
   */
  function issuesByLane(lanes) {
    /** @type {Map<string, IssueLite[]>} */
    const by_lane = new Map();
    const custom_statuses = new Set(openCustomStatuses());
    const in_progress = new Set(
      selectors
        ?.selectBoardColumn('tab:board:in-progress', 'in_progress')
        .map((it) => it.id)
    );
    for (const lane of lanes) {
      /** @type {IssueLite[]} */
      let items =
        selectors && !lane.sources.some((id) => isLoading(issue_stores, id))
          ? selectors.selectBoardColumnUnion(lane.sources, 'ready')
          : [];
      if (custom_statuses.has(lane.status)) {
        items = items.filter((it) => it.status === lane.status);
      } else if (lane === READY_LANE) {
        // bd's `ready` includes custom statuses of its `active` category.
        items = items.filter(
          (it) =>
            !in_progress.has(it.id) &&
            !custom_statuses.has(String(it.status || ''))
        );
      } else if (lane === CLOSED_LANE) {
        const since = closedSince(
          store.getState().board.closed_filter,
          new Date()
        );
        items = items.filter((it) => (it.closed_at ?? -1) >= since);
      }
      by_lane.set(
        lane.id,
        items.sort(
          lane === CLOSED_LANE ? cmpClosedDesc : cmpPriorityThenCreated
        )
      );
    }
    return by_lane;
  }

  function template() {
    const lanes = boardLanes();
    const catalog = readCatalog(issue_stores);
    const { filters } = store.getState();
    const by_lane = issuesByLane(lanes);
    shown_by_id = new Map();
    let count = 0;
    for (const [lane_id, issues] of by_lane) {
      const shown = applyFilters(
        issues,
        filters,
        (id) => catalog.get(id)?.parent
      );
      by_lane.set(lane_id, shown);
      count += shown.length;
      for (const it of shown) {
        shown_by_id.set(it.id, it);
      }
    }
    return html`
      <div class="panel__header">
        ${filterBar({ store, issue_stores, count })}
      </div>
      <div class="lane-tabs" role="group" aria-label="Go to a column">
        ${lanes.map(
          (lane) =>
            html`<button
              type="button"
              class="lane-tab"
              data-lane=${lane.id}
              @click=${() => scrollToLane(lane.id)}
            >
              ${lane.title}
              <span class="lane-tab__count"
                >${by_lane.get(lane.id)?.length ?? 0}</span
              >
            </button>`
        )}
      </div>
      <div class="panel__body board-root" @scroll=${markCurrentLane}>
        ${repeat(
          lanes,
          (lane) => lane.id,
          (lane) => laneTemplate(lane, by_lane.get(lane.id) || [], lanes)
        )}
      </div>
    `;
  }

  /**
   * @param {Lane} lane
   * @param {IssueLite[]} items
   * @param {Lane[]} lanes
   */
  function laneTemplate(lane, items, lanes) {
    const limit = card_limits.get(lane.id) || CARD_PAGE_SIZE;
    const count_label =
      items.length === 1 ? '1 issue' : `${items.length} issues`;
    const is_loading = lane.sources.some((id) => isLoading(issue_stores, id));
    return html`
      <section class="board-column" id=${lane.id} data-status=${lane.status}>
        <header class="board-column__header">
          <h2 class="board-column__title" id="${lane.id}-header">
            ${statusBead(lane.status)}
            <span class="board-column__title-text">${lane.title}</span>
            <span class="board-column__count" aria-label=${count_label}
              >${items.length}</span
            >
          </h2>
          ${lane === CLOSED_LANE ? closedFilterTemplate() : null}
        </header>
        <div class="board-column__body">
          <div
            class="board-column__cards"
            role="list"
            aria-labelledby="${lane.id}-header"
          >
            ${repeat(
              items.slice(0, limit),
              (it) => it.id,
              (it, index) => cardTemplate(it, lane, index === 0, lanes)
            )}
          </div>
          ${items.length > limit
            ? html`<button
                type="button"
                class="btn show-more"
                @click=${() => {
                  card_limits.set(lane.id, limit + CARD_PAGE_SIZE);
                  doRender();
                }}
              >
                Show ${Math.min(CARD_PAGE_SIZE, items.length - limit)} more
              </button>`
            : null}
          ${items.length > 0
            ? null
            : is_loading
              ? skeletonRows(3)
              : html`<p class="board-column__empty">${lane.empty}</p>`}
        </div>
      </section>
    `;
  }

  function closedFilterTemplate() {
    const current = store.getState().board.closed_filter;
    return html`<span class="select-pill select-pill--quiet">
      <select
        id="closed-filter"
        aria-label="Filter closed issues"
        @change=${onClosedFilterChange}
      >
        ${CLOSED_OPTIONS.map(
          (o) =>
            html`<option
              value=${o.value}
              .selected=${live(o.value === current)}
            >
              ${o.label}
            </option>`
        )}
      </select>
      ${icon('chevron_down')}
    </span>`;
  }

  /**
   * @param {IssueLite} it
   * @param {Lane} lane
   * @param {boolean} is_first
   * @param {Lane[]} lanes
   */
  function cardTemplate(it, lane, is_first, lanes) {
    const title = it.title || '(no title)';
    const { display } = store.getState();
    const waits_for = lane === BLOCKED_LANE ? it.blocked_by || [] : [];
    return html`
      <div
        class="board-card"
        data-issue-id=${it.id}
        role="listitem"
        tabindex=${is_first ? '0' : '-1'}
        aria-label="Issue ${title} - Column ${lane.title}"
        draggable="true"
        @click=${() => onCardClick(it.id)}
        @dragstart=${(/** @type {DragEvent} */ ev) => onDragStart(ev, it.id)}
        @dragend=${onDragEnd}
      >
        <div class="board-card__top">
          ${typeBadge(it.issue_type)} ${issueId(it.id)}
          <span
            class="board-card__move"
            title="Move to another column"
            @click=${(/** @type {Event} */ ev) => ev.stopPropagation()}
          >
            ${icon('move')}
            <select
              aria-label="Move ${it.id} to another column"
              @change=${(/** @type {Event} */ ev) => onMoveSelect(ev, it.id)}
            >
              ${lanes.map(
                (o) =>
                  html`<option value=${o.status} .selected=${live(o === lane)}>
                    ${o.title}
                  </option>`
              )}
            </select>
          </span>
        </div>
        <div class="board-card__title">${title}</div>
        ${waits_for.length > 0
          ? html`<div class="board-card__blocked">
              Waits for ${waits_for.join(', ')}
            </div>`
          : null}
        <div class="board-card__meta">
          ${priorityBadge(it.priority)} ${phaseBadge(it)} ${leaseBadge(it)}
          ${display.due ? dueChip(it) : null}
          ${display.labels ? (it.labels || []).map(labelChip) : null}
          ${avatar(it.assignee)}
        </div>
      </div>
    `;
  }

  /** @type {string|null} */
  let dragging_id = null;

  /**
   * @param {string} id
   */
  function onCardClick(id) {
    if (!dragging_id) {
      gotoIssue(id);
    }
  }

  /**
   * @param {DragEvent} ev
   * @param {string} id
   */
  function onDragStart(ev, id) {
    dragging_id = id;
    if (ev.dataTransfer) {
      ev.dataTransfer.setData('text/plain', id);
      ev.dataTransfer.effectAllowed = 'move';
    }
    const target = /** @type {HTMLElement} */ (ev.target);
    target.classList.add('board-card--dragging');
    mount_element.classList.add('is-dragging');
    log('dragstart %s', id);
  }

  /**
   * @param {DragEvent} ev
   */
  function onDragEnd(ev) {
    const target = /** @type {HTMLElement} */ (ev.target);
    target.classList.remove('board-card--dragging');
    mount_element.classList.remove('is-dragging');
    setDropTarget(null);
    // The click that ends a drag comes after this event.
    setTimeout(() => {
      dragging_id = null;
    }, 0);
    log('dragend');
  }

  /**
   * @param {Event} ev
   * @param {string} id
   */
  function onMoveSelect(ev, id) {
    const select = /** @type {HTMLSelectElement} */ (ev.currentTarget);
    void moveIssue(id, select.value);
  }

  /**
   * Set the status that puts an issue in another lane.
   *
   * @param {string} id
   * @param {string} new_status - A lane's status, or a custom status.
   */
  async function moveIssue(id, new_status) {
    // An issue under a live agent lease is being worked on right now: a
    // status write would move it out from under the lease holder.
    const issue = shown_by_id.get(id);
    if (issue && hasLiveLease(issue)) {
      const holder = workgraphMeta(issue).lease_holder;
      log('move %s blocked: live lease held by %s', id, holder);
      showToast(`Held by agent ${holder} — status change blocked`, 'error');
      doRender();
      return;
    }
    if (!transport) {
      log('no transport available, status update skipped');
      showToast('Cannot update status: not connected', 'error');
      return;
    }
    try {
      log('update-status %s → %s', id, new_status);
      await transport('update-status', { id, status: new_status });
      showToast('Status updated', 'success', 1500);
    } catch (err) {
      log('update-status failed: %o', err);
      showToast('Failed to update status', 'error');
      doRender();
    }
  }

  /**
   * @param {string} lane_id
   */
  function scrollToLane(lane_id) {
    document
      .getElementById(lane_id)
      ?.scrollIntoView({ inline: 'start', block: 'nearest' });
  }

  /**
   * On a phone one lane fills the screen: mark the tab of the one in view.
   */
  function markCurrentLane() {
    const root = mount_element.querySelector('.board-root');
    if (!root) {
      return;
    }
    const middle = root.scrollLeft + root.clientWidth / 2;
    for (const tab of Array.from(mount_element.querySelectorAll('.lane-tab'))) {
      const lane = document.getElementById(
        /** @type {HTMLElement} */ (tab).dataset.lane || ''
      );
      const left = lane ? lane.offsetLeft : 0;
      const is_current =
        Boolean(lane) &&
        left <= middle &&
        middle < left + /** @type {HTMLElement} */ (lane).offsetWidth;
      tab.toggleAttribute('data-current', is_current);
    }
  }

  function doRender() {
    render(template(), mount_element);
    markCurrentLane();
  }

  mount_element.addEventListener('keydown', (ev) => {
    const target = ev.target;
    if (!target || !(target instanceof HTMLElement)) {
      return;
    }
    // Do not intercept keys inside editable controls
    const tag = String(target.tagName || '').toLowerCase();
    if (
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      target.isContentEditable === true
    ) {
      return;
    }
    const card = target.closest('.board-card');
    if (!card) {
      return;
    }
    const key = { j: 'ArrowDown', k: 'ArrowUp' }[ev.key] || ev.key;
    if (key === 'Enter' || key === ' ') {
      ev.preventDefault();
      const id = card.getAttribute('data-issue-id');
      if (id) {
        gotoIssue(id);
      }
      return;
    }
    if (
      key !== 'ArrowUp' &&
      key !== 'ArrowDown' &&
      key !== 'ArrowLeft' &&
      key !== 'ArrowRight'
    ) {
      return;
    }
    ev.preventDefault();
    // Column context
    const col = /** @type {HTMLElement|null} */ (card.closest('.board-column'));
    if (!col) {
      return;
    }
    const body = col.querySelector('.board-column__body');
    if (!body) {
      return;
    }
    /** @type {HTMLElement[]} */
    const cards = Array.from(body.querySelectorAll('.board-card'));
    const idx = cards.indexOf(/** @type {HTMLElement} */ (card));
    if (idx === -1) {
      return;
    }
    if (key === 'ArrowDown' && idx < cards.length - 1) {
      moveFocus(cards[idx], cards[idx + 1]);
      return;
    }
    if (key === 'ArrowUp' && idx > 0) {
      moveFocus(cards[idx], cards[idx - 1]);
      return;
    }
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      // Find adjacent column with at least one card
      /** @type {HTMLElement[]} */
      const cols = Array.from(mount_element.querySelectorAll('.board-column'));
      const col_idx = cols.indexOf(col);
      if (col_idx === -1) {
        return;
      }
      const dir = key === 'ArrowRight' ? 1 : -1;
      let next_idx = col_idx + dir;
      /** @type {HTMLElement|null} */
      let target_col = null;
      while (next_idx >= 0 && next_idx < cols.length) {
        const candidate = cols[next_idx];
        const c_body = /** @type {HTMLElement|null} */ (
          candidate.querySelector('.board-column__body')
        );
        const c_cards = c_body
          ? Array.from(c_body.querySelectorAll('.board-card'))
          : [];
        if (c_cards.length > 0) {
          target_col = candidate;
          break;
        }
        next_idx += dir;
      }
      if (target_col) {
        const first = /** @type {HTMLElement|null} */ (
          target_col.querySelector('.board-column__body .board-card')
        );
        if (first) {
          moveFocus(/** @type {HTMLElement} */ (card), first);
        }
      }
      return;
    }
  });

  /** @type {Element | null} */
  let drop_target = null;

  /**
   * @param {Element | null} column
   */
  function setDropTarget(column) {
    if (column !== drop_target) {
      drop_target?.classList.remove('board-column--drag-over');
      column?.classList.add('board-column--drag-over');
      drop_target = column;
    }
  }

  mount_element.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    if (ev.dataTransfer) {
      ev.dataTransfer.dropEffect = 'move';
    }
    const target = /** @type {HTMLElement} */ (ev.target);
    setDropTarget(target.closest('.board-column') || drop_target);
  });

  mount_element.addEventListener('dragleave', (ev) => {
    const related = /** @type {HTMLElement|null} */ (ev.relatedTarget);
    if (!related || !mount_element.contains(related)) {
      setDropTarget(null);
    }
  });

  mount_element.addEventListener('drop', (ev) => {
    ev.preventDefault();
    setDropTarget(null);
    const target = /** @type {HTMLElement} */ (ev.target);
    const new_status = target
      .closest('.board-column')
      ?.getAttribute('data-status');
    const issue_id = ev.dataTransfer?.getData('text/plain');
    if (!new_status || !issue_id) {
      log('drop outside a column or without an issue');
      return;
    }
    void moveIssue(issue_id, new_status);
  });

  /**
   * @param {HTMLElement} from
   * @param {HTMLElement} to
   */
  function moveFocus(from, to) {
    from.tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
  }

  /**
   * @param {Event} ev
   */
  function onClosedFilterChange(ev) {
    const { value } = /** @type {HTMLSelectElement} */ (ev.target);
    store.setState({ board: { closed_filter: normalizeClosedFilter(value) } });
  }

  /** @type {AppState | null} */
  let rendered_state = null;
  store.subscribe((s) => {
    // Opening an issue changes the state, and nothing on the board.
    const is_same =
      rendered_state !== null &&
      JSON.stringify({ ...s, selected_id: null }) ===
        JSON.stringify({ ...rendered_state, selected_id: null });
    rendered_state = s;
    if (!is_same) {
      doRender();
    }
  });
  selectors?.subscribe(() => doRender(), BOARD_CLIENT_IDS);

  return {
    async load() {
      log('load');
      doRender();
    },
    clear() {
      mount_element.replaceChildren();
    }
  };
}
