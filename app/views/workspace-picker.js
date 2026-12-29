/**
 * @import { WorkspaceInfo } from '../state.js'
 */
import { html, render } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { icon } from '../utils/icons.js';
import { debug } from '../utils/logging.js';
import { workspaceNames } from '../utils/workspace-name.js';

/**
 * Create the workspace picker. With one workspace it is a plain name.
 *
 * @param {HTMLElement} mount_element
 * @param {{ getState: () => any, subscribe: (fn: (s: any) => void) => () => void }} store
 * @param {(workspace_path: string) => Promise<void>} onWorkspaceChange
 */
export function createWorkspacePicker(mount_element, store, onWorkspaceChange) {
  const log = debug('views:workspace-picker');
  let is_switching = false;

  /**
   * @param {Event} ev
   */
  async function onChange(ev) {
    const select = /** @type {HTMLSelectElement} */ (ev.target);
    const new_path = select.value;
    if (!new_path || new_path === store.getState().workspace?.current?.path) {
      return;
    }
    log('switching workspace to %s', new_path);
    is_switching = true;
    doRender();
    try {
      await onWorkspaceChange(new_path);
    } catch (err) {
      log('workspace switch failed: %o', err);
    } finally {
      is_switching = false;
      doRender();
    }
  }

  function template() {
    const { current, available = [] } = store.getState().workspace || {};
    if (available.length === 0) {
      return null;
    }
    const names = workspaceNames(
      available.map((/** @type {WorkspaceInfo} */ ws) => ws.path)
    );
    /** @type {WorkspaceInfo} */
    const active =
      available.find(
        (/** @type {WorkspaceInfo} */ ws) => ws.path === current?.path
      ) || available[0];
    const branch = active.branch
      ? html`<span
          class="workspace-picker__branch"
          title="Branch ${active.branch}"
          >${icon('branch')}${active.branch}</span
        >`
      : null;
    if (available.length === 1) {
      return html`<div class="workspace-picker workspace-picker--single">
        <span class="workspace-picker__label" title=${active.path}
          >${names.get(active.path)}</span
        >
        ${branch}
      </div>`;
    }
    return html`<div class="workspace-picker" aria-busy=${is_switching}>
      <span class="workspace-picker__field">
        <select
          class="workspace-picker__select"
          title=${active.path}
          aria-label="Select project workspace"
          ?disabled=${is_switching}
          @change=${onChange}
        >
          ${available.map(
            (/** @type {WorkspaceInfo} */ ws) =>
              html`<option
                value=${ws.path}
                title=${ws.path}
                .selected=${live(ws.path === current?.path)}
              >
                ${names.get(ws.path)}
              </option>`
          )}
        </select>
        ${icon('chevron_down')}
      </span>
      ${branch}
    </div>`;
  }

  function doRender() {
    render(template(), mount_element);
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
