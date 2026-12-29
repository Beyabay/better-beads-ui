/**
 * @import { ViewName } from '../state.js'
 */
import { html, render } from 'lit-html';
import { icon } from '../utils/icons.js';

/** @type {readonly { view: ViewName, label: string, glyph: 'list' | 'board' | 'epics' }[]} */
const TABS = [
  { view: 'issues', label: 'Issues', glyph: 'list' },
  { view: 'board', label: 'Board', glyph: 'board' },
  { view: 'epics', label: 'Epics', glyph: 'epics' }
];

/**
 * The navigation between the views: tabs in the header, and a bar at the
 * bottom of the screen on a phone.
 *
 * @param {HTMLElement} mount_element
 * @param {{ getState: () => any, subscribe: (fn: (s: any) => void) => () => void }} store
 * @param {{ gotoView: (v: ViewName) => void }} router
 */
export function createTopNav(mount_element, store, router) {
  function doRender() {
    const active = store.getState().view || 'issues';
    render(
      html`<nav class="header-nav" aria-label="Views">
        ${TABS.map(
          ({ view, label, glyph }) =>
            html`<a
              href="#/${view}"
              class="tab ${view === active ? 'active' : ''}"
              aria-current=${view === active ? 'page' : 'false'}
              @click=${(/** @type {MouseEvent} */ ev) => {
                ev.preventDefault();
                router.gotoView(view);
              }}
              >${icon(glyph)}<span>${label}</span></a
            >`
        )}
      </nav>`,
      mount_element
    );
  }

  doRender();
  const unsubscribe = store.subscribe(doRender);

  return {
    destroy() {
      unsubscribe();
      render(null, mount_element);
    }
  };
}
