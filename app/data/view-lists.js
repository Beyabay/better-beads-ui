/**
 * @import { ViewName } from '../state.js'
 * @import { ListSpec, WantedList } from './tab-subscriptions.js'
 */
import {
  isDoneStatus,
  normalizeStatusFilters,
  openCustomStatuses
} from '../utils/status.js';
import { CATALOG_ID } from './catalog.js';

/**
 * The server list behind the Issues view.
 *
 * A single status can have a list of its own. A selection of several has none,
 * so the view gets a wider list and narrows the rows itself. Closed issues are
 * only asked for when the filter wants them, because there can be thousands.
 *
 * @param {{ status?: unknown }} filters
 * @returns {ListSpec}
 */
export function issuesSpec(filters) {
  const selected = normalizeStatusFilters(filters.status);
  const [first] = selected;
  if (first === 'ready') {
    return { type: 'ready-issues' };
  }
  if (first === 'all') {
    return { type: 'all-issues', params: { closed: true } };
  }
  if (selected.length === 1 && first === 'in_progress') {
    return { type: 'in-progress-issues' };
  }
  const done = selected.filter((s) => isDoneStatus(s));
  if (done.length === 0) {
    return { type: 'all-issues' };
  }
  return done.length === selected.length
    ? { type: 'closed-issues' }
    : { type: 'all-issues', params: { closed: true } };
}

/**
 * The lists to follow, by client id: those of the active view, and the catalog
 * of open issues that the filters and suggestions are made of.
 *
 * The Blocked column has two sources: `bd blocked` reports only issues blocked
 * by a dependency, so issues whose stored status is `blocked` need a list of
 * their own. One list holds every open custom status; the Board splits it into
 * a column per status.
 *
 * @param {{ view: ViewName, filters: { status?: unknown } }} state
 * @returns {Record<string, WantedList>}
 */
export function listsFor({ view, filters }) {
  return {
    ...listsForView(view, filters),
    [CATALOG_ID]: { spec: { type: 'all-issues' }, title: 'issues' }
  };
}

/**
 * @param {ViewName} view
 * @param {{ status?: unknown }} filters
 * @returns {Record<string, WantedList>}
 */
function listsForView(view, filters) {
  if (view === 'issues') {
    return {
      'tab:issues': { spec: issuesSpec(filters), title: 'issues list' }
    };
  }
  if (view === 'epics') {
    return { 'tab:epics': { spec: { type: 'epics' }, title: 'epics' } };
  }
  return {
    'tab:board:ready': {
      spec: { type: 'ready-issues' },
      title: 'board (Ready)'
    },
    'tab:board:in-progress': {
      spec: { type: 'in-progress-issues' },
      title: 'board (In progress)'
    },
    'tab:board:closed': {
      spec: { type: 'closed-issues' },
      title: 'board (Closed)'
    },
    'tab:board:blocked': {
      spec: { type: 'blocked-issues' },
      title: 'board (Blocked)'
    },
    'tab:board:status-blocked': {
      spec: { type: 'status-blocked-issues' },
      title: 'board (Blocked)'
    },
    ...(openCustomStatuses().length > 0
      ? {
          'tab:board:custom': {
            spec: { type: 'custom-status-issues' },
            title: 'board (custom statuses)'
          }
        }
      : {})
  };
}
