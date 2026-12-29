/**
 * @import { DisplayOptions, Filters, StatePatch, ViewName } from '../state.js'
 */
import {
  DEFAULT_DISPLAY,
  normalizeClosedFilter,
  normalizeFilters
} from '../state.js';
import { ISSUE_TYPES } from '../utils/issue-type.js';
import { debug } from '../utils/logging.js';
import { getCustomStatuses, setCustomStatuses } from '../utils/status.js';

// The keys of beads-ui, so its settings survive the move to this app.
const KEYS = {
  filters: 'beads-ui.filters',
  view: 'beads-ui.view',
  board: 'beads-ui.board',
  display: 'beads-ui.display',
  statuses: 'beads-ui.statuses',
  workspace: 'beads-ui.workspace'
};

const log = debug('preferences');

/**
 * @param {string} key - A key of localStorage that holds JSON.
 * @returns {any} The saved value, or null when there is none to use.
 */
export function readSaved(key) {
  try {
    return JSON.parse(window.localStorage.getItem(key) || 'null');
  } catch (err) {
    log('%s is not readable: %o', key, err);
    return null;
  }
}

/**
 * @returns {Filters}
 */
function readFilters() {
  const saved = readSaved(KEYS.filters) || {};
  // An earlier version saved the types under another name.
  const filters = normalizeFilters({
    ...saved,
    type: saved.type || saved.types
  });
  return {
    ...filters,
    type: filters.type.filter((t) => ISSUE_TYPES.includes(t))
  };
}

/**
 * @returns {DisplayOptions}
 */
function readDisplay() {
  const saved = readSaved(KEYS.display) || {};
  const entries = Object.entries(DEFAULT_DISPLAY).map(([key, fallback]) => [
    key,
    typeof saved[key] === 'boolean' ? saved[key] : fallback
  ]);
  return Object.fromEntries(entries);
}

/**
 * @returns {ViewName}
 */
function readView() {
  const saved = window.localStorage.getItem(KEYS.view);
  return saved === 'epics' || saved === 'board' ? saved : 'issues';
}

/**
 * Everything remembered from the last visit. The custom statuses come first:
 * a filter on one is only valid once it is known.
 *
 * @returns {StatePatch}
 */
export function loadPreferences() {
  setCustomStatuses(readSaved(KEYS.statuses));
  return {
    filters: readFilters(),
    view: readView(),
    board: {
      closed_filter: normalizeClosedFilter(readSaved(KEYS.board)?.closed_filter)
    },
    display: readDisplay(),
    custom_statuses: [...getCustomStatuses()]
  };
}

/**
 * Save the settings of the state each time they change.
 *
 * @param {{ getState: () => import('../state.js').AppState, subscribe: (fn: (s: import('../state.js').AppState) => void) => () => void }} store
 */
export function savePreferences(store) {
  /**
   * @param {import('../state.js').AppState} s
   * @returns {[string, string][]}
   */
  const valuesOf = (s) => [
    [KEYS.filters, JSON.stringify(s.filters)],
    [KEYS.view, s.view],
    [KEYS.board, JSON.stringify(s.board)],
    [KEYS.display, JSON.stringify(s.display)],
    [KEYS.statuses, JSON.stringify(s.custom_statuses)]
  ];
  const saved = new Map(valuesOf(store.getState()));
  store.subscribe((s) => {
    for (const [key, value] of valuesOf(s)) {
      if (saved.get(key) !== value) {
        saved.set(key, value);
        window.localStorage.setItem(key, value);
      }
    }
  });
}

/**
 * The workspace this tab was on, or else the one picked last in any tab.
 *
 * @returns {string | null}
 */
export function savedWorkspace() {
  return (
    window.sessionStorage.getItem(KEYS.workspace) ||
    window.localStorage.getItem(KEYS.workspace)
  );
}

/**
 * @param {string} path
 */
export function saveWorkspace(path) {
  window.sessionStorage.setItem(KEYS.workspace, path);
  window.localStorage.setItem(KEYS.workspace, path);
}
