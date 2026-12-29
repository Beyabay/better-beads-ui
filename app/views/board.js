/**
 * @import { AppState } from '../state.js'
 */
import { html, render } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { repeat } from 'lit-html/directives/repeat.js';
import { CATALOG_ID, readCatalog } from '../data/catalog.js';
import { unionOf } from '../data/list-selectors.js';
import {
  cmpClosedDesc,
  cmpPriorityThenCreated,
  finishedAt
} from '../data/sort.js';
import { isLoading } from '../data/subscription-issue-stores.js';
import { createStore, normalizeClosedFilter } from '../state.js';
import { statusBead } from '../utils/badges.js';
import { daysAgo } from '../utils/dates.js';
import { errorText } from '../utils/errors.js';
import {
  freshFroggorPicture,
  froggorPicture,
  lengthOf,
  takeMoment
} from '../utils/froggor.js';
import { bead, icon } from '../utils/icons.js';
import { isUrgent, issueDetails, issueFacts } from '../utils/issue-facts.js';
import { applyFilters } from '../utils/issue-filters.js';
import { debug } from '../utils/logging.js';
import { openCustomStatuses, statusLabel } from '../utils/status.js';
import { showToast } from '../utils/toast.js';
import { hasLiveLease, workgraphMeta } from '../utils/workgraph-badge.js';
import { emptyState, missingList } from './empty-state.js';
import {
  NO_FILTERS,
  activeFilters,
  filterBar,
  onWideChange
} from './filters.js';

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
 * there. A lane shows a list of the server, the open issues of its status, or
 * both: Blocked also holds issues blocked by a dependency, whose own status is
 * `open`.
 *
 * @typedef {{ id: string, title: string, status: string, list?: string, is_by_status?: boolean, empty: string }} Lane
 */

const CARD_PAGE_SIZE = 60;

/** How long a moved card waits in its new lane for the server to agree. */
const MOVE_TIMEOUT_MS = 5000;

/** @type {Lane} */
const BLOCKED_LANE = {
  id: 'blocked-col',
  title: 'Blocked',
  status: 'blocked',
  list: 'tab:board:blocked',
  is_by_status: true,
  empty: 'Nothing is stuck'
};

/** @type {Lane} */
const READY_LANE = {
  id: 'ready-col',
  title: 'Ready',
  status: 'open',
  list: 'tab:board:ready',
  empty: 'Nothing is ready to start'
};

/** @type {Lane} */
const PROGRESS_LANE = {
  id: 'in-progress-col',
  title: 'In progress',
  status: 'in_progress',
  is_by_status: true,
  empty: 'Nothing in progress'
};

/** @type {Lane} */
const CLOSED_LANE = {
  id: 'closed-col',
  title: 'Closed',
  status: 'closed',
  list: 'tab:board:closed',
  empty: 'Nothing closed in this time'
};

/** @type {readonly { value: string, label: string }[]} */
const CLOSED_OPTIONS = [
  { value: 'today', label: 'Today' },
  { value: '3', label: '3 days' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' }
];

const BOARD_CLIENT_IDS = [
  'tab:board:blocked',
  'tab:board:ready',
  'tab:board:closed',
  CATALOG_ID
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
      is_by_status: true,
      empty: 'Nothing here'
    })),
    CLOSED_LANE
  ];
}

/**
 * A lane name that fits under a thumb: "In progress" becomes "Progress".
 *
 * @param {string} title
 */
function shortTitle(title) {
  const name = title.replace(/^In /, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * Create the Board view. Every lane is computed from the issue stores, so the
 * board follows each push from the server.
 *
 * Open lanes sort by priority, then by age. Closed sorts newest first.
 *
 * @param {HTMLElement} mount_element
 * @param {(type: string, payload?: unknown) => Promise<unknown>} send
 * @param {(id: string) => void} gotoIssue - Navigate to issue detail.
 * @param {ReturnType<typeof createStore>} [app_store]
 * @param {any} [issue_stores]
 * @returns {{ load: () => Promise<void> }}
 */
export function createBoardView(
  mount_element,
  send,
  gotoIssue,
  app_store,
  issue_stores = undefined
) {
  const log = debug('views:board');
  const store = app_store || createStore();
  /** @type {Map<string, number>} */
  const card_limits = new Map();
  /** @type {Map<string, IssueLite>} */
  let shown_by_id = new Map();
  /**
   * A card that was just moved. It is drawn in its new lane until the lists of
   * the server say the same.
   *
   * @type {{ issue: IssueLite, lane_id: string } | null}
   */
  let move = null;
  /**
   * What Froggor does while a card is dragged. Otherwise he sleeps in the first
   * empty lane.
   *
   * @type {{ name: 'wait' | 'wait-over' | 'gulp', lane_id: string, picture: string } | null}
   */
  let froggor = null;

  /**
   * @param {'wait' | 'wait-over' | 'gulp'} name
   * @param {string} lane_id
   * @param {number} [length_ms] - After this he goes back to sleep.
   */
  function setFroggor(name, lane_id, length_ms) {
    const now = { name, lane_id, picture: freshFroggorPicture(name) };
    froggor = now;
    doRender();
    if (length_ms) {
      setTimeout(() => {
        if (froggor === now) {
          froggor = null;
          doRender();
        }
      }, length_ms);
    }
  }

  /**
   * @param {Lane} lane
   */
  function isLaneLoading(lane) {
    return (
      (lane.list !== undefined && isLoading(issue_stores, lane.list)) ||
      (lane.is_by_status === true && isLoading(issue_stores, CATALOG_ID))
    );
  }

  /**
   * The issues of a lane, before the filters.
   *
   * @param {Lane} lane
   * @param {Lane[]} lanes
   * @returns {IssueLite[]}
   */
  function issuesOf(lane, lanes) {
    if (!issue_stores || isLaneLoading(lane)) {
      return [];
    }
    /** @type {IssueLite[]} */
    const listed = lane.list ? issue_stores.snapshotFor(lane.list) : [];
    if (lane === CLOSED_LANE) {
      const since = daysAgo(Number(store.getState().board.closed_filter) || 0);
      return listed.filter((it) => finishedAt(it) >= since).sort(cmpClosedDesc);
    }
    if (lane.is_by_status) {
      /** @type {IssueLite[]} */
      const open = issue_stores.snapshotFor(CATALOG_ID);
      return unionOf([
        listed,
        open.filter((it) => it.status === lane.status)
      ]).sort(cmpPriorityThenCreated);
    }
    // bd's `ready` includes work in progress and some custom statuses.
    return listed.filter(
      (it) => !lanes.some((l) => l.is_by_status && l.status === it.status)
    );
  }

  /**
   * Draw a moved card where it goes. A card that waits for another issue also
   * stays in Blocked.
   *
   * @param {Map<string, IssueLite[]>} by_lane
   */
  function applyMove(by_lane) {
    if (!move) {
      return;
    }
    const { issue, lane_id } = move;
    const holds = (/** @type {IssueLite[]} */ items) =>
      items.some((it) => it.id === issue.id);
    const old_lanes = [...by_lane].filter(
      ([id, items]) =>
        id !== lane_id &&
        !(id === BLOCKED_LANE.id && issue.blocked_by?.length) &&
        holds(items)
    );
    const target = by_lane.get(lane_id) || [];
    if (holds(target) && old_lanes.length === 0) {
      move = null;
      return;
    }
    for (const [id, items] of old_lanes) {
      by_lane.set(
        id,
        items.filter((it) => it.id !== issue.id)
      );
    }
    if (!holds(target)) {
      by_lane.set(lane_id, [issue, ...target]);
    }
  }

  function template() {
    const lanes = boardLanes();
    const catalog = readCatalog(issue_stores);
    const state = store.getState();
    /** @type {Map<string, IssueLite[]>} */
    const by_lane = new Map(
      lanes.map((lane) => [
        lane.id,
        applyFilters(
          issuesOf(lane, lanes),
          state.filters,
          (id) => catalog.get(id)?.parent
        )
      ])
    );
    applyMove(by_lane);
    const shown = [...by_lane.values()].flat();
    shown_by_id = new Map(shown.map((it) => [it.id, it]));
    const count = shown.length;
    const is_loaded = !lanes.some(isLaneLoading);
    const is_filtered = activeFilters({ ...state, view: 'board' }).length > 0;
    // He sleeps in one lane only, and does not hop while the lists arrive.
    const empty_lane = is_loaded
      ? lanes.find((lane) => by_lane.get(lane.id)?.length === 0)
      : undefined;
    const froggor_lane_id = froggor?.lane_id ?? empty_lane?.id;
    return html`
      <div class="panel__header">
        ${filterBar({ store, issue_stores, count })}
      </div>
      ${is_loaded && is_filtered && count === 0
        ? emptyState({
            title: 'Nothing matches',
            text: 'No issue on the board fits these filters.',
            action: 'Clear the filters',
            onAction: () => store.setState({ filters: NO_FILTERS })
          })
        : html`<div class="panel__body board-root" @scroll=${markCurrentLane}>
              ${repeat(
                lanes,
                (lane) => lane.id,
                (lane) =>
                  laneTemplate(lane, by_lane.get(lane.id) || [], lanes, {
                    has_froggor: lane.id === froggor_lane_id,
                    is_filtered
                  })
              )}
            </div>
            <div class="lane-tabs" role="group" aria-label="Go to a column">
              ${lanes.map(
                (lane) =>
                  html`<button
                    type="button"
                    class="lane-tab"
                    data-lane=${lane.id}
                    aria-label="${lane.title}, ${by_lane.get(lane.id)?.length ??
                    0}"
                    @click=${() => scrollToLane(lane.id)}
                  >
                    ${statusBead(lane.status)}
                    <span class="lane-tab__name"
                      >${shortTitle(lane.title)}</span
                    >
                  </button>`
              )}
            </div>`}
    `;
  }

  /**
   * @param {Lane} lane
   * @param {IssueLite[]} items
   * @param {Lane[]} lanes
   * @param {{ has_froggor: boolean, is_filtered: boolean }} options
   */
  function laneTemplate(lane, items, lanes, { has_froggor, is_filtered }) {
    const limit = card_limits.get(lane.id) || CARD_PAGE_SIZE;
    const count_label =
      items.length === 1 ? '1 issue' : `${items.length} issues`;
    const is_loading = isLaneLoading(lane);
    const is_empty = items.length === 0 && !is_loading;
    return html`
      <section
        class="board-column ${is_empty ? 'board-column--empty' : ''}"
        id=${lane.id}
        data-status=${lane.status}
      >
        <header class="board-column__header">
          <h2 class="board-column__title" id="${lane.id}-header">
            ${statusBead(lane.status)}
            <span class="board-column__title-text">${lane.title}</span>
            ${is_loading
              ? null
              : html`<span
                  class="board-column__count"
                  role="img"
                  aria-label=${count_label}
                  >${items.length}</span
                >`}
          </h2>
          ${lane === CLOSED_LANE ? closedFilterTemplate() : null}
        </header>
        ${has_froggor
          ? html`<div class="board-column__froggor">
              <img
                class="froggor"
                src=${froggor?.picture ?? froggorPicture('sleep')}
                alt=""
                draggable="false"
              />
            </div>`
          : null}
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
          ${is_loading
            ? missingList(
                issue_stores,
                lane.list ? [lane.list, CATALOG_ID] : [CATALOG_ID],
                3
              )
            : null}
          ${is_empty
            ? html`<p class="board-column__empty">
                ${is_filtered ? 'Nothing matches here' : lane.empty}
              </p>`
            : null}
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
    const facts = issueFacts(
      it,
      lane === BLOCKED_LANE ? it.blocked_by || [] : []
    );
    const details = issueDetails(it);
    return html`
      <div
        class="board-card"
        data-issue-id=${it.id}
        role="listitem"
        tabindex=${is_first ? '0' : '-1'}
        aria-label=${[title, it.id, ...facts, lane.title].join(', ')}
        draggable="true"
        @click=${() => onCardClick(it.id)}
        @dragstart=${(/** @type {DragEvent} */ ev) => onDragStart(ev, it.id)}
        @dragend=${onDragEnd}
      >
        <div class="board-card__title">${title}</div>
        <div class="board-card__line ${details ? 'has-details' : ''}">
          <span class="board-card__facts"
            ><span class="mono">${it.id}</span>${facts.map(
              (fact) => `, ${fact}`
            )}</span
          >
          ${details
            ? html`<span class="board-card__details">${details}</span>`
            : null}
        </div>
        ${isUrgent(it)
          ? html`<span class="board-card__mark" title="Late or critical"
              >${bead('open')}</span
            >`
          : null}
        <span
          class="board-card__move"
          title="Move to another column"
          @click=${(/** @type {Event} */ ev) => ev.stopPropagation()}
        >
          ${icon('more')}
          <select
            aria-label="Move ${it.id} to another column"
            @change=${(/** @type {Event} */ ev) =>
              moveIssue(
                it.id,
                /** @type {HTMLSelectElement} */ (ev.currentTarget).value
              )}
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
    // The browser takes the picture that follows the pointer after this event.
    setTimeout(() => target.classList.add('board-card--dragging'), 0);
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
    /** @type {IssueLite[]} */
    const blocked = issue_stores?.snapshotFor(BLOCKED_LANE.list) || [];
    const waits_for = blocked.find((it) => it.id === id)?.blocked_by || [];
    if (new_status === READY_LANE.status && waits_for.length > 0) {
      showToast(`${id} stays in Blocked: it waits for ${waits_for.join(', ')}`);
      doRender();
      return;
    }
    const lane = boardLanes().find((it) => it.status === new_status);
    if (issue && lane) {
      move = { issue, lane_id: lane.id };
      if (froggor?.name === 'wait' && froggor.lane_id === lane.id) {
        setFroggor('gulp', lane.id, takeMoment('gulp'));
      }
      doRender();
    }
    const this_move = move;
    const forgetMove = () => {
      if (move === this_move) {
        move = null;
        doRender();
      }
    };
    try {
      log('update-status %s → %s', id, new_status);
      await send('update-status', { id, status: new_status });
      setTimeout(forgetMove, MOVE_TIMEOUT_MS);
    } catch (err) {
      log('update-status failed: %o', err);
      showToast(errorText(err, 'The issue was not moved'), 'error');
      forgetMove();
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
   * On a phone one lane fills the screen: mark the tab of the one in view, and
   * keep that tab in view when there are more than fit.
   */
  function markCurrentLane() {
    const root = mount_element.querySelector('.board-root');
    if (!root) {
      return;
    }
    /** @type {HTMLElement | null} */
    const bar = mount_element.querySelector('.lane-tabs');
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
      if (is_current && tab.getAttribute('aria-current') !== 'true' && bar) {
        const { offsetLeft, offsetWidth } = /** @type {HTMLElement} */ (tab);
        bar.scrollLeft = offsetLeft - (bar.clientWidth - offsetWidth) / 2;
      }
      tab.setAttribute('aria-current', String(is_current));
      lane?.toggleAttribute('data-current', is_current);
    }
  }

  let has_started = false;

  /**
   * On a phone the board opens on the work that is ready, not on what is stuck.
   */
  function startAtReady() {
    const root = mount_element.querySelector('.board-root');
    const lane = document.getElementById(READY_LANE.id);
    if (has_started || !root || !lane || root.clientWidth === 0) {
      return;
    }
    has_started = true;
    if (lane.offsetWidth * 2 > root.clientWidth) {
      root.scrollTo({ left: lane.offsetLeft, behavior: 'instant' });
    }
  }

  function markOpenIssue() {
    const { selected_id } = store.getState();
    for (const card of Array.from(
      mount_element.querySelectorAll('.board-card')
    )) {
      card.classList.toggle(
        'board-card--open',
        card.getAttribute('data-issue-id') === selected_id
      );
    }
  }

  /**
   * A card loses the focus when it goes to another place on the board.
   *
   * @param {Element | null} before - What had the focus before the render.
   */
  function keepFocus(before) {
    const id = before?.closest('.board-card')?.getAttribute('data-issue-id');
    if (!before || !id || document.activeElement === before) {
      return;
    }
    const card = Array.from(mount_element.querySelectorAll('.board-card')).find(
      (it) => it.getAttribute('data-issue-id') === id
    );
    const target =
      before.tagName === 'SELECT' ? card?.querySelector('select') : card;
    /** @type {HTMLElement | null | undefined} */ (target)?.focus();
  }

  function doRender() {
    const focused = document.activeElement;
    render(template(), mount_element);
    keepFocus(focused);
    markOpenIssue();
    startAtReady();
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
    /** @type {HTMLElement | null | undefined} */
    let next;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      next = cards[idx + (key === 'ArrowDown' ? 1 : -1)];
    } else {
      const cols = Array.from(mount_element.querySelectorAll('.board-column'));
      const at = cols.indexOf(col);
      const beside =
        key === 'ArrowRight' ? cols.slice(at + 1) : cols.slice(0, at).reverse();
      next = beside
        .map(
          (column) =>
            /** @type {HTMLElement | null} */ (
              column.querySelector('.board-card')
            )
        )
        .find(Boolean);
    }
    if (next) {
      moveFocus(cards[idx], next);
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
      if (froggor?.name === 'wait') {
        setFroggor('wait-over', froggor.lane_id, lengthOf('wait-over'));
      }
      if (column?.matches('.board-column--empty:has(.froggor)')) {
        setFroggor('wait', column.id);
      }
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
    const target = /** @type {HTMLElement} */ (ev.target);
    const new_status = target
      .closest('.board-column')
      ?.getAttribute('data-status');
    const issue_id = ev.dataTransfer?.getData('text/plain');
    if (!new_status || !issue_id) {
      log('drop outside a column or without an issue');
      setDropTarget(null);
      return;
    }
    void moveIssue(issue_id, new_status);
    setDropTarget(null);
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
    // Opening an issue changes the state, and only a highlight on the board.
    const is_same =
      rendered_state !== null &&
      JSON.stringify({ ...s, selected_id: null }) ===
        JSON.stringify({ ...rendered_state, selected_id: null });
    rendered_state = s;
    if (is_same) {
      markOpenIssue();
    } else {
      doRender();
    }
  });
  issue_stores?.subscribeFor(BOARD_CLIENT_IDS, doRender);
  onWideChange(doRender);

  return {
    async load() {
      log('load');
      doRender();
    }
  };
}
