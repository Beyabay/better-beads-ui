/**
 * Minimal app state store with subscription.
 */
import { normalizeLabelFilter } from './utils/label-filter.js';
import { debug } from './utils/logging.js';
import { normalizeStatusFilters } from './utils/status.js';

/**
 * @import { CustomStatus } from './protocol.js'
 * @import { StatusFilter } from './utils/status.js'
 */

/**
 * What the lists are narrowed to. An empty value means no filter.
 *
 * The status filter is exactly `['ready']`, exactly `['all']` (every issue,
 * closed ones too) or a subset of the stored statuses. Empty means every open
 * issue. `assignee` is a name, or `UNASSIGNED` for issues without one. `epic`
 * is the id of an epic.
 *
 * @typedef {{ status: StatusFilter[], search: string, type: string[], label: string, assignee: string, epic: string }} Filters
 */

/**
 * What a row or a card shows besides its title.
 *
 * @typedef {{ labels: boolean, due: boolean, updated: boolean, created: boolean }} DisplayOptions
 */

/**
 * @typedef {'issues'|'epics'|'board'} ViewName
 */

/**
 * @typedef {'today'|'3'|'7'|'30'} ClosedFilter
 */

/**
 * @typedef {{ closed_filter: ClosedFilter }} BoardState
 */

/**
 * @typedef {Object} WorkspaceInfo
 * @property {string} path - Full path to workspace
 * @property {string} database - Path to the database file
 * @property {number} [pid] - Process ID of the daemon
 * @property {string} [version] - Version of beads
 * @property {string} [branch] - Git branch the workspace is on
 */

/**
 * @typedef {Object} WorkspaceState
 * @property {WorkspaceInfo | null} current - Currently active workspace
 * @property {WorkspaceInfo[]} available - All available workspaces
 */

/**
 * `custom_statuses` mirrors the workspace's custom statuses registered in
 * utils/status.js, so views re-render when they arrive or change. `labels`
 * holds every label the workspace uses.
 *
 * @typedef {{ selected_id: string | null, view: ViewName, filters: Filters, display: DisplayOptions, board: BoardState, workspace: WorkspaceState, custom_statuses: CustomStatus[], labels: string[] }} AppState
 */

/**
 * @typedef {{ selected_id?: string | null, view?: ViewName, filters?: Partial<Record<keyof Filters, unknown>>, display?: Partial<DisplayOptions>, board?: Partial<BoardState>, workspace?: Partial<WorkspaceState>, custom_statuses?: CustomStatus[], labels?: string[] }} StatePatch
 */

/** @type {DisplayOptions} */
export const DEFAULT_DISPLAY = {
  labels: false,
  due: true,
  updated: false,
  created: false
};

/** @type {readonly ClosedFilter[]} */
export const CLOSED_FILTERS = ['today', '3', '7', '30'];

/**
 * Turn anything into valid filters: a patch, a saved value, or nothing.
 *
 * @param {Partial<Record<keyof Filters, unknown>>} [value]
 * @returns {Filters}
 */
export function normalizeFilters(value = {}) {
  const types = Array.isArray(value.type) ? value.type : [value.type];
  return {
    status: normalizeStatusFilters(value.status),
    search: typeof value.search === 'string' ? value.search : '',
    type: types.filter((t) => typeof t === 'string' && t !== ''),
    label: normalizeLabelFilter(value.label),
    assignee: normalizeLabelFilter(value.assignee),
    epic: normalizeLabelFilter(value.epic)
  };
}

/**
 * @param {unknown} value
 * @returns {ClosedFilter}
 */
export function normalizeClosedFilter(value) {
  const known = CLOSED_FILTERS.find((f) => f === value);
  return known || 'today';
}

/**
 * Create a simple store for application state.
 *
 * @param {StatePatch} [initial]
 * @returns {{ getState: () => AppState, setState: (patch: StatePatch) => void, subscribe: (fn: (s: AppState) => void) => () => void }}
 */
export function createStore(initial = {}) {
  const log = debug('state');
  /** @type {AppState} */
  let state = {
    selected_id: initial.selected_id ?? null,
    view: initial.view ?? 'issues',
    filters: normalizeFilters(initial.filters),
    display: { ...DEFAULT_DISPLAY, ...initial.display },
    board: {
      closed_filter: normalizeClosedFilter(initial.board?.closed_filter)
    },
    workspace: {
      current: initial.workspace?.current ?? null,
      available: initial.workspace?.available ?? []
    },
    custom_statuses: initial.custom_statuses ?? [],
    labels: initial.labels ?? []
  };

  /** @type {Set<(s: AppState) => void>} */
  const subs = new Set();

  function emit() {
    for (const fn of Array.from(subs)) {
      try {
        fn(state);
      } catch (err) {
        log('subscriber failed: %o', err);
      }
    }
  }

  return {
    getState() {
      return state;
    },
    /**
     * Update state. Nested objects can be partial.
     *
     * @param {StatePatch} patch
     */
    setState(patch) {
      /** @type {AppState} */
      const next = {
        ...state,
        ...patch,
        filters: patch.filters
          ? normalizeFilters({ ...state.filters, ...patch.filters })
          : state.filters,
        display: { ...state.display, ...patch.display },
        board: { ...state.board, ...patch.board },
        workspace: { ...state.workspace, ...patch.workspace }
      };
      if (JSON.stringify(next) === JSON.stringify(state)) {
        return;
      }
      state = next;
      log('state change %o', state);
      emit();
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    }
  };
}
