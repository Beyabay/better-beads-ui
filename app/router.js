import { issueHashFor } from './utils/issue-url.js';
import { debug } from './utils/logging.js';

/**
 * Hash-based router for tabs (issues/epics/board) and deep-linked issue ids.
 */

/**
 * @param {string} text - May hold a percent sign that encodes nothing.
 */
function decode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Parse an application hash and extract the selected issue id.
 * Supports canonical form "#/(issues|epics|board)?issue=<id>" and legacy
 * "#/issue/<id>" which we will rewrite to the canonical form.
 *
 * @param {string} hash
 * @returns {string | null}
 */
export function parseHash(hash) {
  const h = String(hash || '');
  // Extract the fragment sans leading '#'
  const frag = h.startsWith('#') ? h.slice(1) : h;
  const qIndex = frag.indexOf('?');
  const query = qIndex >= 0 ? frag.slice(qIndex + 1) : '';
  if (query) {
    const params = new URLSearchParams(query);
    const id = params.get('issue');
    if (id) {
      return id;
    }
  }
  // Legacy pattern: #/issue/<id>
  const m = /^\/issue\/([^\s?#]+)/.exec(frag);
  return m && m[1] ? decode(m[1]) : null;
}

/**
 * Parse a workspace path from an application hash.
 * Supports "#/(issues|epics|board)?workspace=<path>[&issue=<id>]" and the
 * legacy "#/issue/<id>?workspace=<path>".
 * URLSearchParams already percent-decodes the value once, which is enough.
 *
 * @param {string} hash
 * @returns {string | null}
 */
export function parseWorkspace(hash) {
  const h = String(hash || '');
  const frag = h.startsWith('#') ? h.slice(1) : h;
  const qIndex = frag.indexOf('?');
  const query = qIndex >= 0 ? frag.slice(qIndex + 1) : '';
  if (!query) {
    return null;
  }
  const value = new URLSearchParams(query).get('workspace');
  return value && value.length > 0 ? value : null;
}

/**
 * Parse the current view from hash.
 *
 * @param {string} hash
 * @returns {'issues'|'epics'|'board'}
 */
export function parseView(hash) {
  const h = String(hash || '');
  if (/^#\/epics(\b|\/|$)/.test(h)) {
    return 'epics';
  }
  if (/^#\/board(\b|\/|$)/.test(h)) {
    return 'board';
  }
  // Default to issues (also covers #/issues and unknown/empty)
  return 'issues';
}

/**
 * @param {{ getState: () => any, setState: (patch: any) => void }} store
 */
export function createHashRouter(store) {
  const log = debug('router');
  /** @type {(ev?: HashChangeEvent) => any} */
  const onHashChange = () => {
    const hash = window.location.hash || '';
    // Rewrite legacy #/issue/<id> to canonical #/issues?issue=<id>
    const legacyMatch = /^#\/issue\/([^\s?#]+)/.exec(hash);
    if (legacyMatch && legacyMatch[1]) {
      const id = decode(legacyMatch[1]);
      // Update state immediately for consumers expecting sync selection
      store.setState({ selected_id: id, view: 'issues' });
      // Carry a workspace over, so the link still opens on its own project
      const workspace = parseWorkspace(hash);
      const next =
        `#/issues?issue=${encodeURIComponent(id)}` +
        (workspace ? `&workspace=${encodeURIComponent(workspace)}` : '');
      if (window.location.hash !== next) {
        window.location.hash = next;
        return; // will trigger handler again
      }
    }
    const id = parseHash(hash);
    const view = parseView(hash);
    log('hash change → view=%s id=%s', view, id);
    store.setState({ selected_id: id, view });
  };

  /** How many entries of the history the open issue panel added. */
  const panelDepth = () => Number(window.history.state?.panel_depth) || 0;

  return {
    start() {
      window.addEventListener('hashchange', onHashChange);
      onHashChange();
    },
    stop() {
      window.removeEventListener('hashchange', onHashChange);
    },
    /**
     * @param {string} id
     * @param {{ is_step?: boolean }} [options] - A step to the next issue takes
     *   the place of this one in the history. Any other way there adds to it.
     */
    gotoIssue(id, { is_step = false } = {}) {
      // Keep current view in hash and append issue param via helper
      const s = store.getState ? store.getState() : { view: 'issues' };
      const view = s.view || 'issues';
      const next = issueHashFor(view, id);
      log('goto issue %s (view=%s)', id, view);
      const depth = panelDepth();
      if (window.location.hash !== next) {
        if (is_step) {
          window.history.replaceState({ panel_depth: depth }, '', next);
          onHashChange();
        } else {
          // Behind a panel that a link opened there is no page of this app.
          const is_from_link = s.selected_id && depth === 0;
          window.location.hash = next;
          window.history.replaceState(
            { panel_depth: is_from_link ? 0 : depth + 1 },
            ''
          );
        }
      } else {
        // Force state update even if hash is the same
        store.setState({ selected_id: id, view });
      }
    },
    /**
     * Close the open issue. Back must not open it again, so this leaves the
     * history as it was before the first issue.
     *
     * @param {'issues'|'epics'|'board'} view
     */
    closeIssue(view) {
      const depth = panelDepth();
      if (depth > 0) {
        window.history.go(-depth);
      } else {
        window.history.replaceState(null, '', `#/${view}`);
      }
      store.setState({ selected_id: null, view });
    },
    /**
     * Navigate to a top-level view.
     *
     * @param {'issues'|'epics'|'board'} view
     */
    gotoView(view) {
      const s = store.getState ? store.getState() : { selected_id: null };
      const id = s.selected_id;
      const next = id ? issueHashFor(view, id) : `#/${view}`;
      log('goto view %s (id=%s)', view, id || '');
      if (window.location.hash !== next) {
        window.location.hash = next;
      } else {
        store.setState({ view, selected_id: null });
      }
    }
  };
}
