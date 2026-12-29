import { html, render } from 'lit-html';
import { CATALOG_ID, readCatalog } from '../data/catalog.js';

/**
 * Keep the names the browser offers while somebody types an issue, a label or
 * an assignee. The inputs refer to the lists by id.
 *
 * @param {HTMLElement} mount_element
 * @param {any} issue_stores
 */
export function createSuggestions(mount_element, issue_stores) {
  function doRender() {
    const { issues, labels, assignees } = readCatalog(issue_stores);
    render(
      html`
        <datalist id="known-issues">
          ${issues.map(
            (it) => html`<option value=${it.id}>${it.title}</option>`
          )}
        </datalist>
        <datalist id="known-labels">
          ${labels.map((name) => html`<option value=${name}></option>`)}
        </datalist>
        <datalist id="known-assignees">
          ${assignees.map((name) => html`<option value=${name}></option>`)}
        </datalist>
      `,
      mount_element
    );
  }

  doRender();
  issue_stores.subscribeFor(CATALOG_ID, doRender);
}
