/**
 * @import { MessageType } from '../protocol.js'
 */
import { html, render } from 'lit-html';
import { readCatalog } from '../data/catalog.js';
import { priorityLabel } from '../utils/badges.js';
import {
  closeDialog,
  closeOnBackdrop,
  openDialog,
  stayAboveKeyboard
} from '../utils/dialog.js';
import { errorText } from '../utils/errors.js';
import { icon } from '../utils/icons.js';
import { ISSUE_TYPES, typeLabel } from '../utils/issue-type.js';
import { priority_levels } from '../utils/priority.js';

const TYPE_KEY = 'beads-ui.new.type';
const PRIORITY_KEY = 'beads-ui.new.priority';

/**
 * The type and priority used last time.
 */
function readDefaults() {
  const type = window.localStorage.getItem(TYPE_KEY) || '';
  const priority = window.localStorage.getItem(PRIORITY_KEY) || '';
  return {
    type: ISSUE_TYPES.includes(type) ? type : 'task',
    priority: /^[0-4]$/.test(priority) ? priority : '2'
  };
}

/**
 * @param {HTMLElement} mount_element
 * @param {(type: MessageType, payload?: unknown) => Promise<unknown>} sendFn
 * @param {{ gotoIssue: (id: string) => void }} router
 * @param {any} [issue_stores]
 */
export function createNewIssueDialog(
  mount_element,
  sendFn,
  router,
  issue_stores = undefined
) {
  const dialog = document.createElement('dialog');
  dialog.id = 'new-issue-dialog';
  dialog.setAttribute('aria-labelledby', 'new-issue-title');
  mount_element.appendChild(dialog);

  let is_busy = false;
  let error = '';

  // What was typed stays in the form, for the next time it opens.
  function close() {
    closeDialog(dialog);
  }

  function clear() {
    error = '';
    doRender();
    /** @type {HTMLFormElement} */ (dialog.querySelector('form')).reset();
    dialog.querySelector('details')?.removeAttribute('open');
  }

  function cancel() {
    close();
    clear();
  }

  /**
   * @param {Event} [ev]
   */
  async function submit(ev) {
    ev?.preventDefault();
    const form = /** @type {HTMLFormElement} */ (dialog.querySelector('form'));
    const data = new FormData(form);
    /**
     * @param {string} name
     */
    const text = (name) => String(data.get(name) || '').trim();
    const title = text('title').replace(/\s*\n\s*/g, ' ');
    if (is_busy) {
      return;
    }
    if (!title) {
      error = 'Give the issue a title';
      doRender();
      /** @type {HTMLElement} */ (form.querySelector('#new-title')).focus();
      return;
    }
    const labels = text('labels')
      .split(',')
      .map((label) => label.trim())
      .filter(Boolean);
    const optional = {
      description: text('description'),
      assignee: text('assignee'),
      parent: text('parent'),
      due: text('due')
    };
    is_busy = true;
    error = '';
    doRender();
    try {
      const result = /** @type {{ id?: string }} */ (
        await sendFn('create-issue', {
          title,
          type: text('type'),
          priority: Number(text('priority')),
          ...(labels.length > 0 ? { labels } : {}),
          ...Object.fromEntries(
            Object.entries(optional).filter(([, value]) => value !== '')
          )
        })
      );
      window.localStorage.setItem(TYPE_KEY, text('type'));
      window.localStorage.setItem(PRIORITY_KEY, text('priority'));
      close();
      clear();
      if (result?.id) {
        router.gotoIssue(result.id);
      }
    } catch (err) {
      error = errorText(err, 'The issue could not be created');
    } finally {
      is_busy = false;
      doRender();
    }
  }

  /**
   * @param {KeyboardEvent} ev
   */
  function onTitleKeydown(ev) {
    if (ev.key === 'Enter' && !ev.isComposing) {
      ev.preventDefault();
      ev.stopPropagation();
      void submit();
    }
  }

  function template() {
    const defaults = readDefaults();
    const { epics } = readCatalog(issue_stores);
    return html`<form
      id="new-issue-form"
      class="new-issue"
      novalidate
      @submit=${submit}
    >
      <header class="new-issue__header">
        <h2 id="new-issue-title">New issue</h2>
        <button
          type="button"
          class="icon-button new-issue__close"
          aria-label="Close"
          title="Close (Esc)"
          @click=${close}
        >
          ${icon('close')}
        </button>
      </header>
      <div class="new-issue__body">
        <textarea
          id="new-title"
          name="title"
          class="new-issue__title"
          rows="1"
          autocomplete="off"
          required
          placeholder="What needs to happen?"
          aria-label="Title"
          aria-describedby="new-issue-error"
          @keydown=${onTitleKeydown}
        ></textarea>
        <p class="new-issue__error" id="new-issue-error" role="alert">
          ${error}
        </p>
        <details class="new-issue__more">
          <summary>
            ${icon('chevron_right')}
            <span>Add details</span>
            <span class="new-issue__defaults"
              >${typeLabel(defaults.type)},
              ${priorityLabel(Number(defaults.priority)).toLowerCase()}
              priority</span
            >
          </summary>
          <div class="new-issue__fields">
            <label class="field field--wide">
              <span>Description</span>
              <textarea
                id="new-description"
                name="description"
                rows="3"
                placeholder="Markdown works here"
              ></textarea>
            </label>
            <label class="field">
              <span>Type</span>
              <select id="new-type" name="type">
                ${ISSUE_TYPES.map(
                  (t) =>
                    html`<option value=${t} ?selected=${t === defaults.type}>
                      ${typeLabel(t)}
                    </option>`
                )}
              </select>
            </label>
            <label class="field">
              <span>Priority</span>
              <select id="new-priority" name="priority">
                ${priority_levels.map(
                  (_, i) =>
                    html`<option
                      value=${String(i)}
                      ?selected=${String(i) === defaults.priority}
                    >
                      ${priorityLabel(i)}
                    </option>`
                )}
              </select>
            </label>
            ${epics.length > 0
              ? html`<label class="field">
                  <span>Epic</span>
                  <select id="new-parent" name="parent">
                    <option value="">None</option>
                    ${epics.map(
                      (it) =>
                        html`<option value=${it.id}>
                          ${it.title || it.id}
                        </option>`
                    )}
                  </select>
                </label>`
              : null}
            <label class="field">
              <span>Assignee</span>
              <input
                id="new-assignee"
                name="assignee"
                type="text"
                autocomplete="off"
                data-suggest="assignees"
                placeholder="Nobody yet"
              />
            </label>
            <label class="field">
              <span>Labels</span>
              <input
                id="new-labels"
                name="labels"
                type="text"
                autocomplete="off"
                data-suggest="labels"
                placeholder="Separate by comma"
              />
            </label>
            <label class="field">
              <span>Due</span>
              <input id="new-due" name="due" type="date" />
            </label>
          </div>
        </details>
      </div>
      <footer class="new-issue__actions">
        <button type="button" class="btn" id="btn-cancel" @click=${cancel}>
          Cancel
        </button>
        <button
          type="submit"
          class="btn primary"
          id="btn-create"
          title="Create (Ctrl+Enter)"
          ?disabled=${is_busy}
        >
          ${is_busy ? 'Creating…' : 'Create issue'}
        </button>
      </footer>
    </form>`;
  }

  function doRender() {
    render(template(), dialog);
  }

  closeOnBackdrop(dialog, close);
  stayAboveKeyboard(dialog);
  dialog.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      void submit();
    }
  });

  return {
    open() {
      error = '';
      doRender();
      openDialog(dialog);
      /** @type {HTMLElement} */ (dialog.querySelector('#new-title')).focus();
    },
    close
  };
}
