/**
 * @import { ViewName } from '../state.js'
 */
import { html, render } from 'lit-html';

/** @type {readonly { view: ViewName, label: string }[]} */
const TABS = [
  { view: 'issues', label: 'Issues' },
  { view: 'board', label: 'Board' },
  { view: 'epics', label: 'Epics' }
];

/**
 * The navigation between the views, in the header.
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
          ({ view, label }) =>
            html`<a
              href="#/${view}"
              class="tab ${view === active ? 'active' : ''}"
              aria-current=${view === active ? 'page' : 'false'}
              @click=${(/** @type {MouseEvent} */ ev) => {
                ev.preventDefault();
                router.gotoView(view);
              }}
              >${label}</a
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
