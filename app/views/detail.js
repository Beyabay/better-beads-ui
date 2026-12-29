/**
 * @import { DateValue } from '../utils/dates.js'
 */
import { html, render } from 'lit-html';
import { guard } from 'lit-html/directives/guard.js';
import { keyed } from 'lit-html/directives/keyed.js';
import { parseView } from '../router.js';
import { statusBead } from '../utils/badges.js';
import {
  describeDue,
  formatDateValue,
  timeAgo,
  toDateInput
} from '../utils/dates.js';
import { errorText } from '../utils/errors.js';
import { icon } from '../utils/icons.js';
import {
  prioritySelect,
  statusSelect,
  typeSelect
} from '../utils/inline-selects.js';
import { typeLabel } from '../utils/issue-type.js';
import { issueHashFor } from '../utils/issue-url.js';
import { debug } from '../utils/logging.js';
import { renderMarkdown } from '../utils/markdown.js';
import { isDoneStatus, statusLabel } from '../utils/status.js';
import { showToast } from '../utils/toast.js';
import {
  hasLiveLease,
  leaseBadge,
  phaseBadge,
  workgraphMeta
} from '../utils/workgraph-badge.js';
import { createDeleteDialog } from './delete-dialog.js';
import { emptyState, skeletonRows } from './empty-state.js';

/**
 * @typedef {Object} LinkedIssue
 * @property {string} id
 * @property {string} [title]
 * @property {string} [status]
 * @property {number} [priority]
 * @property {string} [issue_type]
 * @property {string} [dependency_type] - `blocks`, `parent-child`, `related`…
 */

/**
 * @typedef {Object} Comment
 * @property {number | string} id
 * @property {string} [author]
 * @property {string} text
 * @property {string} [created_at]
 */

/**
 * @typedef {Object} IssueDetail
 * @property {string} id
 * @property {string} [title]
 * @property {string} [description]
 * @property {string} [design]
 * @property {string} [acceptance]
 * @property {string} [acceptance_criteria] - The name bd uses.
 * @property {string} [notes]
 * @property {string} [status]
 * @property {string} [issue_type]
 * @property {(string|null)} [close_reason]
 * @property {DateValue} [created_at]
 * @property {DateValue} [updated_at]
 * @property {DateValue} [closed_at]
 * @property {string} [started_at]
 * @property {string} [defer_until]
 * @property {string} [due_at]
 * @property {string} [assignee]
 * @property {number} [priority]
 * @property {string[]} [labels]
 * @property {LinkedIssue[]} [dependencies]
 * @property {LinkedIssue[]} [dependents]
 * @property {number} [comment_count]
 * @property {Comment[]} [comments]
 * @property {Record<string, unknown> | null} [metadata]
 */

/**
 * @typedef {'description' | 'acceptance' | 'design' | 'notes'} TextField
 */

/**
 * What somebody typed into an issue and did not save yet. `before` is the text
 * the edit started with.
 *
 * @typedef {Object} TypedText
 * @property {{ field: TextField | 'title' | 'assignee', text: string, before: string, is_saving?: boolean } | null} draft
 * @property {string} label_text
 * @property {string} comment_text
 * @property {boolean} is_commenting
 */

/**
 * @returns {TypedText}
 */
function nothingTyped() {
  return {
    draft: null,
    label_text: '',
    comment_text: '',
    is_commenting: false
  };
}

/**
 * Whether there is text that is neither saved nor on its way.
 *
 * @param {TypedText} typed
 */
function hasUnsavedText({ draft, label_text, comment_text, is_commenting }) {
  return Boolean(
    (draft && !draft.is_saving) ||
    label_text.trim() ||
    (comment_text.trim() && !is_commenting)
  );
}

/** @type {readonly { field: TextField, title: string }[]} */
const TEXT_SECTIONS = [
  { field: 'description', title: 'Description' },
  { field: 'acceptance', title: 'Acceptance criteria' },
  { field: 'design', title: 'Design' },
  { field: 'notes', title: 'Notes' }
];

/**
 * @param {IssueDetail} issue
 * @param {TextField} field
 */
function textOf(issue, field) {
  return field === 'acceptance'
    ? issue.acceptance || issue.acceptance_criteria || ''
    : issue[field] || '';
}

/**
 * Create the issue view shown in the issue panel.
 *
 * @param {HTMLElement} mount_element - Element to render into.
 * @param {(type: string, payload?: unknown) => Promise<unknown>} sendFn - RPC transport.
 * @param {(hash: string) => void} [navigateFn] - Navigation function; defaults to setting location.hash.
 * @param {any} [issue_stores] - Issue stores for live updates.
 * @param {() => string} [getWorkspace] - Two workspaces can use the same ids.
 * @returns {{ load: (id: string) => Promise<void>, setJira: (is_configured: boolean) => void, showError: (id: string, err: unknown) => void, clear: () => void, destroy: () => void }} View API.
 */
export function createDetailView(
  mount_element,
  sendFn,
  navigateFn = (hash) => (window.location.hash = hash),
  issue_stores = undefined,
  getWorkspace = () => ''
) {
  const log = debug('views:detail');
  /** @type {IssueDetail | null} */
  let current = null;
  /** @type {string | null} */
  let current_id = null;
  /**
   * The changes of this issue that are on their way, and the issue as the
   * server has it.
   *
   * @type {{ count: number, last: Promise<unknown>, saved: Partial<IssueDetail> }}
   */
  let saves = { count: 0, last: Promise.resolve(), saved: {} };
  /**
   * The text typed into this issue. A push from the server renders the view
   * again, and must not replace what is being typed.
   */
  let typed = nothingTyped();
  /** The same for the issues that were open before. @type {Map<string, TypedText>} */
  const typed_by_issue = new Map();
  let load_error = '';
  let has_jira = false;
  let is_pushing = false;
  /** @type {Set<string>} */
  const comments_loading = new Set();
  /** @type {Map<string, number>} */
  const comments_loaded_counts = new Map();
  /** @type {Map<string, string>} */
  const comments_load_errors = new Map();

  /** The issues this page is deleting: they close when the server answers. @type {Set<string>} */
  const deleting = new Set();

  const delete_dialog = createDeleteDialog(performDelete);

  /**
   * @param {string} id
   */
  async function performDelete(id) {
    deleting.add(id);
    try {
      await sendFn('delete-issue', { id });
    } catch (err) {
      log('delete failed: %o', err);
      showToast(errorText(err, 'Failed to delete issue'), 'error');
      return;
    } finally {
      deleting.delete(id);
    }
    if (current_id === id) {
      current = null;
      current_id = null;
      doRender();
      navigateFn(`#/${parseView(window.location.hash || '')}`);
    }
  }

  /**
   * @param {string} id
   */
  async function pushToJira(id) {
    is_pushing = true;
    doRender();
    try {
      await sendFn('jira-push', { id });
      showToast(`${id} is in Jira`, 'success');
    } catch (err) {
      showToast(errorText(err, 'Jira did not take the issue'), 'error');
    }
    is_pushing = false;
    doRender();
  }

  /**
   * @param {string} id
   */
  function issueHref(id) {
    return issueHashFor(parseView(window.location.hash || ''), id);
  }

  /**
   * Take over the issue the server answered with, alone or as a list of one.
   * Its answers leave the comments out.
   *
   * @param {unknown} answer
   */
  function adopt(answer) {
    const updated = Array.isArray(answer) ? answer[0] : answer;
    if (!updated || typeof updated !== 'object') {
      return;
    }
    const comments = current?.comments;
    current = /** @type {IssueDetail} */ (updated);
    if (comments && !current.comments) {
      current.comments = comments;
    }
  }

  /**
   * Send one change of the current issue. It shows at once; changes made in
   * quick succession are sent one after the other.
   *
   * @param {string} type
   * @param {Record<string, unknown>} payload
   * @param {string} failure - Shown when bd gives no reason.
   * @param {Partial<IssueDetail>} [preview] - Shown until the server answers.
   * @returns {Promise<boolean>} Whether the change was saved.
   */
  async function save(type, payload, failure, preview = {}) {
    if (!current) {
      return false;
    }
    const queue = saves;
    if (queue.count === 0) {
      queue.saved = current;
    }
    current = { ...current, ...preview };
    queue.count++;
    doRender();
    const request = queue.last.then(() => sendFn(type, payload));
    queue.last = request.catch(() => {});
    try {
      const updated = await request;
      queue.saved = { ...queue.saved, ...preview };
      // An earlier answer does not know the changes that still wait.
      if (queue === saves && queue.count === 1) {
        adopt(updated);
      }
      return true;
    } catch (err) {
      log('%s failed: %o', type, err);
      if (queue === saves && current) {
        const undo = Object.keys(preview).map((key) => [
          key,
          queue.saved[/** @type {keyof IssueDetail} */ (key)]
        ]);
        current = { ...current, ...Object.fromEntries(undo) };
      }
      showToast(errorText(err, failure), 'error');
      return false;
    } finally {
      queue.count--;
      // Pushes wait during a save. An issue that is gone gets no later one.
      if (queue === saves && queue.count === 0 && isGone()) {
        refreshFromStore();
      }
      doRender();
    }
  }

  // --- Editing ---

  /**
   * @param {TextField | 'title' | 'assignee'} field
   * @param {string} text
   */
  function startEdit(field, text) {
    typed.draft = { field, text, before: text };
    doRender();
    const input = /** @type {HTMLTextAreaElement | HTMLInputElement | null} */ (
      mount_element.querySelector('[data-draft]')
    );
    input?.focus();
    if (field === 'title' || field === 'assignee') {
      input?.select();
    }
  }

  function cancelEdit() {
    const field = typed.draft?.field;
    typed.draft = null;
    doRender();
    if (field) {
      focusEditButton(field);
    }
  }

  /**
   * The focus falls to the page when its field goes away, and there the keys of
   * the panel do not work.
   *
   * @param {TextField | 'title' | 'assignee'} field
   */
  function focusEditButton(field) {
    if (document.activeElement === document.body) {
      /** @type {HTMLElement | null} */ (
        mount_element.querySelector(`[data-edit="${field}"]`)
      )?.focus();
    }
  }

  async function saveEdit() {
    const input = /** @type {HTMLTextAreaElement | HTMLInputElement | null} */ (
      mount_element.querySelector('[data-draft]')
    );
    const edited = typed;
    const { draft } = edited;
    if (!current || !draft || !input || draft.is_saving) {
      return;
    }
    const { field, before } = draft;
    const text =
      field === 'title' ? input.value.replace(/\s*\n\s*/g, ' ') : input.value;
    draft.text = text;
    if (text === before) {
      cancelEdit();
      return;
    }
    draft.is_saving = true;
    const { id } = current;
    const is_saved =
      field === 'assignee'
        ? await save(
            'update-assignee',
            { id, assignee: text },
            'Failed to update assignee'
          )
        : await save(
            'edit-text',
            { id, field, value: text },
            `Failed to save ${field}`
          );
    // A failed save keeps the text, so it can be tried again.
    draft.is_saving = false;
    if (is_saved && edited.draft === draft) {
      edited.draft = null;
    }
    doRender();
    if (is_saved && edited === typed) {
      focusEditButton(field);
    }
  }

  /**
   * @param {boolean} is_multiline - Enter adds a line, and Ctrl+Enter saves.
   * @returns {(ev: KeyboardEvent) => void}
   */
  function onDraftKeydown(is_multiline) {
    return (ev) => {
      if (ev.isComposing) {
        return;
      }
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        cancelEdit();
      } else if (
        ev.key === 'Enter' &&
        (!is_multiline || ev.ctrlKey || ev.metaKey)
      ) {
        ev.preventDefault();
        void saveEdit();
      }
    };
  }

  /**
   * @param {Event} ev
   */
  function onDraftInput(ev) {
    if (typed.draft) {
      typed.draft.text = /** @type {HTMLInputElement} */ (
        ev.currentTarget
      ).value;
    }
  }

  function draftActions() {
    return html`<div class="editable-actions">
      <button
        type="button"
        class="btn primary"
        ?disabled=${typed.draft?.is_saving}
        @click=${() => void saveEdit()}
      >
        Save
      </button>
      <button type="button" class="btn" @click=${cancelEdit}>Cancel</button>
    </div>`;
  }

  /**
   * A click on rendered text edits it, except on a link or while selecting.
   *
   * @param {MouseEvent} ev
   * @param {() => void} edit
   */
  function onTextClick(ev, edit) {
    const target = /** @type {HTMLElement} */ (ev.target);
    if (!target.closest('a') && !window.getSelection()?.toString()) {
      edit();
    }
  }

  /**
   * @param {IssueDetail} issue
   * @param {{ field: TextField, title: string }} section
   */
  function textSection(issue, { field, title }) {
    const text = textOf(issue, field);
    const { draft } = typed;
    const name_class =
      field === 'description' ? 'visually-hidden' : 'props-card__title';
    const heading = html`<h3 class=${name_class}>${title}</h3>`;
    if (draft?.field === field) {
      return html`<section class="text-section ${field}">
        <div class="text-section__head">${heading}</div>
        <textarea
          data-draft
          aria-label=${title}
          rows="6"
          .value=${draft.text}
          @input=${onDraftInput}
          @keydown=${onDraftKeydown(true)}
        ></textarea>
        ${draftActions()}
      </section>`;
    }
    if (text.trim() === '') {
      return null;
    }
    const edit = () => startEdit(field, text);
    return html`<section class="text-section ${field}">
      <div class="text-section__head">
        ${heading}
        <button
          type="button"
          class="icon-button"
          title="Edit"
          aria-label="Edit ${title.toLowerCase()}"
          data-edit=${field}
          @click=${edit}
        >
          ${icon('edit')}
        </button>
      </div>
      <div
        class="md editable"
        @click=${(/** @type {MouseEvent} */ ev) => onTextClick(ev, edit)}
      >
        ${guard([text], () => renderMarkdown(text))}
      </div>
    </section>`;
  }

  /**
   * One quiet line for everything the issue does not have yet.
   *
   * @param {IssueDetail} issue
   * @param {('Dependencies' | 'Dependents')[]} empty_lists
   */
  function addLine(issue, empty_lists) {
    const missing = TEXT_SECTIONS.filter(
      ({ field }) =>
        typed.draft?.field !== field && textOf(issue, field).trim() === ''
    );
    if (missing.length === 0 && empty_lists.length === 0) {
      return null;
    }
    return html`<div class="add-line">
      <span>Add</span>
      ${missing.map(
        ({ field, title }) =>
          html`<button
            type="button"
            data-edit=${field}
            @click=${() => startEdit(field, '')}
          >
            ${title}
          </button>`
      )}
      ${empty_lists.map((list) => keyed(list, addLinkForm(list, [])))}
    </div>`;
  }

  /**
   * @param {IssueDetail} issue
   */
  function titleTemplate(issue) {
    const { draft } = typed;
    if (draft?.field === 'title') {
      return html`<div class="detail-title">
        <h2>
          <textarea
            data-draft
            aria-label="Title"
            rows="1"
            .value=${draft.text}
            @input=${onDraftInput}
            @keydown=${onDraftKeydown(false)}
          ></textarea>
        </h2>
        ${draftActions()}
      </div>`;
    }
    const edit = () => startEdit('title', issue.title || '');
    return html`<div class="detail-title">
      <h2>
        <span class="editable" @click=${edit}
          >${issue.title || '(no title)'}</span
        >
        <button
          type="button"
          class="icon-button"
          title="Rename"
          aria-label="Edit title"
          data-edit="title"
          @click=${edit}
        >
          ${icon('edit')}
        </button>
      </h2>
    </div>`;
  }

  // --- Links to other issues ---

  /**
   * Open a linked issue here, and leave clicks with a modifier key to the
   * browser.
   *
   * @param {MouseEvent} ev
   * @param {string} href
   */
  function onLinkClick(ev, href) {
    if (
      ev.button === 0 &&
      !(ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey)
    ) {
      ev.preventDefault();
      navigateFn(href);
    }
  }

  /**
   * @param {LinkedIssue} linked
   * @param {'Dependencies' | 'Dependents' | null} removable - The list a link
   * can be removed from.
   */
  function linkedIssue(linked, removable) {
    const href = issueHref(linked.id);
    const title = linked.title || 'Untitled issue';
    const kind = linked.dependency_type || 'blocks';
    const facts = [
      typeLabel(linked.issue_type),
      statusLabel(linked.status || 'unknown'),
      kind === 'blocks' || kind === 'parent-child'
        ? ''
        : kind.replaceAll('-', ' ')
    ]
      .filter(Boolean)
      .map((fact) => fact.toLowerCase());
    return html`<li
      class="dependency-item ${isDoneStatus(linked.status || '')
        ? 'is-done'
        : ''}"
      data-href=${href}
      @click=${(/** @type {MouseEvent} */ ev) => onLinkClick(ev, href)}
    >
      <a class="dependency-item__link" href=${href}>
        ${statusBead(linked.status || 'unknown')}
        <span class="dependency-item__summary">${title}</span>
        <span class="dependency-item__facts"
          ><span class="dependency-item__id">${linked.id}</span>${facts.map(
            (fact) => html`, <span>${fact}</span>`
          )}</span
        >
      </a>
      ${removable
        ? html`<button
            type="button"
            class="icon-button dependency-item__remove"
            title="Remove link"
            aria-label="Remove dependency ${linked.id}"
            @click=${(/** @type {Event} */ ev) => {
              ev.stopPropagation();
              void changeLink('dep-remove', linked.id, removable);
            }}
          >
            ${icon('close')}
          </button>`
        : null}
    </li>`;
  }

  /**
   * @param {'dep-add' | 'dep-remove'} type
   * @param {string} other
   * @param {'Dependencies' | 'Dependents'} list
   */
  async function changeLink(type, other, list) {
    if (!current) {
      return false;
    }
    const { id } = current;
    const [a, b] = list === 'Dependencies' ? [id, other] : [other, id];
    return save(
      type,
      { a, b, view_id: id },
      type === 'dep-add'
        ? 'Failed to add dependency'
        : 'Failed to remove dependency'
    );
  }

  /**
   * @param {Event} ev
   * @param {LinkedIssue[]} items
   * @param {'Dependencies' | 'Dependents'} list
   */
  async function onAddLink(ev, items, list) {
    ev.preventDefault();
    const form = /** @type {HTMLFormElement} */ (ev.currentTarget);
    const input = /** @type {HTMLInputElement} */ (form.querySelector('input'));
    const target = input.value.trim();
    if (!target || target === current?.id) {
      showToast('Enter a different issue id');
      return;
    }
    if (items.some((d) => d.id === target)) {
      showToast('Link already exists');
      return;
    }
    input.value = '';
    if (!(await changeLink('dep-add', target, list))) {
      input.value = target;
    }
  }

  /**
   * A form that stays folded until somebody asks for it.
   *
   * @param {{ class_name: string, summary: unknown, form: unknown, is_open?: boolean }} props
   */
  function fold({ class_name, summary, form, is_open = false }) {
    return html`<details
      class="fold ${class_name}"
      ?open=${guard([], () => is_open)}
      @keydown=${(/** @type {KeyboardEvent} */ ev) => {
        const details = /** @type {HTMLDetailsElement} */ (ev.currentTarget);
        if (ev.key === 'Escape' && details.open && !ev.isComposing) {
          ev.preventDefault();
          ev.stopPropagation();
          details.open = false;
          details.querySelector('summary')?.focus();
        }
      }}
    >
      <summary
        @click=${(/** @type {Event} */ ev) => {
          // Phones show the keyboard only when the focus moves at once.
          ev.preventDefault();
          const details = /** @type {HTMLDetailsElement} */ (
            /** @type {HTMLElement} */ (ev.currentTarget).parentElement
          );
          details.open = true;
          details.querySelector('input')?.focus();
        }}
      >
        ${summary}
      </summary>
      ${form}
    </details>`;
  }

  /**
   * @param {'Dependencies' | 'Dependents'} list
   * @param {LinkedIssue[]} items
   */
  function addLinkForm(list, items) {
    const is_dependencies = list === 'Dependencies';
    const name = is_dependencies
      ? 'Issue this one waits for'
      : 'Issue that waits for this one';
    const summary = is_dependencies ? 'What it waits for' : 'What it blocks';
    return fold({
      class_name: 'fold--link',
      summary: items.length > 0 ? 'Add another' : summary,
      form: html`<form
        class="add-link"
        @submit=${(/** @type {Event} */ ev) => onAddLink(ev, items, list)}
      >
        <input
          type="text"
          data-suggest="issues"
          autocomplete="off"
          placeholder="Issue ID or title"
          aria-label=${name}
          data-testid=${is_dependencies ? 'add-dependency' : 'add-dependent'}
        />
        <button type="submit" class="btn">Add</button>
      </form>`
    });
  }

  /**
   * @param {'Dependencies' | 'Dependents'} list
   * @param {LinkedIssue[]} items
   */
  function linksCard(list, items) {
    if (items.length === 0) {
      return null;
    }
    return html`<section class="props-card dependency-card">
      <h3 class="props-card__title">
        ${list === 'Dependencies' ? 'Waits for' : 'Blocks'}
      </h3>
      <ul class="dependency-list">
        ${items.map((linked) => linkedIssue(linked, list))}
      </ul>
      ${addLinkForm(list, items)}
    </section>`;
  }

  /**
   * @param {LinkedIssue[]} children
   */
  function childrenCard(children) {
    if (children.length === 0) {
      return null;
    }
    const done = children.filter((it) => isDoneStatus(it.status || '')).length;
    return html`<section class="props-card dependency-card children-card">
      <h3 class="props-card__title">
        Issues in this epic
        <span class="props-card__count"
          >${done} of ${children.length} done</span
        >
      </h3>
      <ul class="dependency-list">
        ${children.map((child) => linkedIssue(child, null))}
      </ul>
    </section>`;
  }

  // --- Properties ---

  /**
   * @param {string} name
   * @param {unknown} value
   * @param {string} [class_name]
   */
  function prop(name, value, class_name = '') {
    return html`<div class="prop ${class_name}">
      <div class="label">${name}</div>
      <div class="value">${value}</div>
    </div>`;
  }

  /**
   * @param {IssueDetail} issue
   */
  function assigneeTemplate(issue) {
    const { draft } = typed;
    if (draft?.field === 'assignee') {
      return html`<input
          type="text"
          data-draft
          data-suggest="assignees"
          autocomplete="off"
          aria-label="Assignee"
          .value=${draft.text}
          @input=${onDraftInput}
          @keydown=${onDraftKeydown(false)}
        />
        ${draftActions()}`;
    }
    const assignee = (issue.assignee || '').trim();
    return html`<button
      type="button"
      class="editable ${assignee ? '' : 'muted'}"
      data-edit="assignee"
      @click=${() => startEdit('assignee', issue.assignee || '')}
    >
      <span class="visually-hidden">Assignee: </span>${assignee || 'Unassigned'}
    </button>`;
  }

  /**
   * @param {Event} ev
   * @param {string} id
   */
  async function onDueChange(ev, id) {
    const input = /** @type {HTMLInputElement} */ (ev.currentTarget);
    const { value } = input;
    // While a year is typed, the field passes through years like 0202.
    if (value && value < '1900') {
      return;
    }
    const is_saved = await save(
      'update-due',
      { id, due: value },
      'Failed to update the due date'
    );
    // Another date can be in the field by now.
    if (!is_saved && current?.id === id && input.value === value) {
      input.value = toDateInput(current.due_at);
    }
  }

  /**
   * The whole field opens the calendar, not only the small icon in it.
   *
   * @param {Event} ev
   */
  function openDatePicker(ev) {
    try {
      /** @type {HTMLInputElement} */ (ev.currentTarget).showPicker?.();
    } catch (err) {
      log('no date picker: %o', err);
    }
  }

  /**
   * @param {IssueDetail} issue
   */
  function dueTemplate(issue) {
    const due = describeDue(issue.due_at, isDoneStatus(issue.status || ''));
    const text = due?.urgency === 'late' ? `${due.text}, late` : due?.text;
    return html`<span class="due-field">
      <span class="due-field__text ${due ? '' : 'muted'}" aria-hidden="true"
        >${text || 'No date'}</span
      >
      <input
        type="date"
        aria-label="Due date"
        .value=${toDateInput(issue.due_at)}
        @click=${openDatePicker}
        @change=${(/** @type {Event} */ ev) => void onDueChange(ev, issue.id)}
      />
    </span>`;
  }

  /**
   * The state is the first thing to change. On a phone it lies under the
   * thumb, with the way to the comments beside it.
   *
   * @param {IssueDetail} issue
   */
  function stateBar(issue) {
    const { id } = issue;
    return html`<div class="state-bar">
      ${statusSelect(issue.status, (ev) => {
        const { value } = /** @type {HTMLSelectElement} */ (ev.currentTarget);
        void save(
          'update-status',
          { id, status: value },
          'Failed to update status',
          { status: value }
        );
      })}
      <button
        type="button"
        class="btn state-bar__comment"
        @click=${() => {
          const input = /** @type {HTMLElement} */ (
            mount_element.querySelector('.comment-input textarea')
          );
          input.focus();
          input.scrollIntoView?.({ block: 'center' });
        }}
      >
        ${icon('comment')}Comment
      </button>
    </div>`;
  }

  /**
   * @param {IssueDetail} issue
   */
  function propertiesCard(issue) {
    const { id } = issue;
    return html`<div class="props-card properties">
      ${issue.close_reason
        ? prop('Close reason', issue.close_reason, 'reason')
        : null}
      ${prop(
        'Priority',
        prioritySelect(issue.priority, (ev) => {
          const priority = Number(
            /** @type {HTMLSelectElement} */ (ev.currentTarget).value
          );
          void save(
            'update-priority',
            { id, priority },
            'Failed to update priority',
            { priority }
          );
        })
      )}
      ${prop(
        'Type',
        typeSelect(issue.issue_type, (ev) => {
          const { value } = /** @type {HTMLSelectElement} */ (ev.currentTarget);
          void save(
            'update-type',
            { id, type: value },
            'Failed to update type',
            { issue_type: value }
          );
        })
      )}
      ${prop('Assignee', assigneeTemplate(issue), 'assignee')}
      ${prop('Due', dueTemplate(issue), 'due')}
      ${prop('Labels', labelsTemplate(issue), 'labels')}
    </div>`;
  }

  /**
   * @param {IssueDetail} issue
   */
  function labelsTemplate(issue) {
    const labels = issue.labels || [];
    return html`<ul>
        ${labels.map(
          (label) =>
            html`<li class="badge">
              <span>${label}</span>
              <button
                type="button"
                class="icon-button"
                title="Remove label"
                aria-label="Remove label ${label}"
                @click=${() =>
                  void save(
                    'label-remove',
                    { id: issue.id, label },
                    'Failed to remove label'
                  )}
              >
                ${icon('close')}
              </button>
            </li>`
        )}
      </ul>
      ${fold({
        class_name: 'fold--label',
        summary:
          labels.length > 0
            ? html`${icon('plus')}<span class="visually-hidden"
                  >Add another label</span
                >`
            : 'No labels',
        is_open: typed.label_text !== '',
        form: html`<form class="add-label" @submit=${onAddLabel}>
          <input
            type="text"
            data-suggest="labels"
            autocomplete="off"
            placeholder="Add label"
            aria-label="Add label"
            .value=${typed.label_text}
            @input=${(/** @type {Event} */ ev) => {
              typed.label_text = /** @type {HTMLInputElement} */ (
                ev.currentTarget
              ).value;
            }}
          />
          <button type="submit" class="btn">Add</button>
        </form>`
      })}`;
  }

  /**
   * @param {Event} ev
   */
  async function onAddLabel(ev) {
    ev.preventDefault();
    const edited = typed;
    const label = edited.label_text.trim();
    if (!current || !label) {
      return;
    }
    if (
      await save('label-add', { id: current.id, label }, 'Failed to add label')
    ) {
      edited.label_text = '';
      doRender();
    }
  }

  /**
   * @param {IssueDetail} issue
   */
  function datesCard(issue) {
    const dates = [
      { name: 'Created', value: issue.created_at },
      { name: 'Started', value: issue.started_at },
      { name: 'Updated', value: issue.updated_at },
      { name: 'Closed', value: issue.closed_at },
      { name: 'Deferred until', value: issue.defer_until }
    ];
    return html`<div class="props-card dates">
      <h3 class="props-card__title visually-hidden">Dates</h3>
      ${dates.map(({ name, value }) => {
        const text = formatDateValue(value);
        return text ? prop(name, text) : null;
      })}
    </div>`;
  }

  /**
   * What an agent control plane wrote on the issue. It is only shown.
   *
   * @param {IssueDetail} issue
   */
  function agentCard(issue) {
    const meta = workgraphMeta(issue);
    if (!meta.phase && !meta.lease_holder) {
      return null;
    }
    return html`<div class="props-card workgraph">
      <h3 class="props-card__title">Agent</h3>
      ${meta.phase ? prop('Phase', phaseBadge(issue)) : null}
      ${meta.workflow_class ? prop('Workflow', meta.workflow_class) : null}
      ${meta.risk_tier ? prop('Risk', meta.risk_tier) : null}
      ${meta.lease_holder
        ? html`${prop(
            'Lease',
            hasLiveLease(issue)
              ? leaseBadge(issue)
              : html`<span class="muted">expired</span>`
          )}
          ${prop(
            'Holder',
            html`<span class="mono">${meta.lease_holder}</span>`
          )}`
        : null}
      ${meta.lease_expires_at_ms
        ? prop('Expires', formatDateValue(meta.lease_expires_at_ms))
        : null}
    </div>`;
  }

  // --- Comments ---

  /**
   * @param {IssueDetail} issue
   */
  function hasCurrentComments(issue) {
    const count = issue.comment_count ?? null;
    if (!Array.isArray(issue.comments)) {
      return count === 0;
    }
    return (
      count === null ||
      issue.comments.length === count ||
      comments_loaded_counts.get(issue.id) === count
    );
  }

  /**
   * Fetch the comments of the selected issue once its details have arrived.
   * They are kept on the issue in the store, which holds on to them until the
   * server sends newer ones.
   *
   * @param {string | null} id
   */
  async function ensureCommentsLoaded(id) {
    if (
      !id ||
      current?.id !== id ||
      hasCurrentComments(current) ||
      comments_loading.has(id) ||
      comments_load_errors.has(id)
    ) {
      return;
    }
    comments_loading.add(id);
    try {
      const comments = await sendFn('get-comments', { id });
      if (Array.isArray(comments) && current?.id === id) {
        comments_loaded_counts.set(id, comments.length);
        const count = current.comment_count ?? comments.length;
        // The count can be ahead of the list. The next push asks again.
        if (comments.length >= count || !current.comments?.length) {
          current.comments = comments;
        }
      }
    } catch (err) {
      log('fetch comments failed %s %o', id, err);
      comments_load_errors.set(id, errorText(err, 'Unable to load comments'));
    } finally {
      comments_loading.delete(id);
      if (current?.id === id) {
        doRender();
      }
    }
  }

  function onCommentsRetry() {
    if (current_id) {
      comments_load_errors.delete(current_id);
      doRender();
      void ensureCommentsLoaded(current_id);
    }
  }

  async function onCommentSubmit() {
    const edited = typed;
    const text = edited.comment_text.trim();
    if (!current || edited.is_commenting || !text) {
      return;
    }
    const { id } = current;
    edited.is_commenting = true;
    doRender();
    try {
      const comments = await sendFn('add-comment', { id, text });
      if (Array.isArray(comments)) {
        edited.comment_text = '';
        if (current?.id === id) {
          current.comments = comments;
          comments_loaded_counts.set(id, comments.length);
          comments_load_errors.delete(id);
        }
      }
    } catch (err) {
      log('add comment failed %s %o', id, err);
      showToast(errorText(err, 'Failed to add comment'), 'error');
    } finally {
      edited.is_commenting = false;
      doRender();
    }
  }

  /**
   * @param {IssueDetail} issue
   */
  function commentsTemplate(issue) {
    const { comment_text, is_commenting } = typed;
    const comments = issue.comments || [];
    const error = comments_load_errors.get(issue.id);
    return html`<section class="comments">
      <h3 class="props-card__title">
        Comments
        ${comments.length > 0
          ? html`<span class="props-card__count">${comments.length}</span>`
          : null}
      </h3>
      ${error
        ? html`<div class="muted" role="alert">
            ${error}
            <button type="button" class="btn" @click=${onCommentsRetry}>
              Retry
            </button>
          </div>`
        : null}
      ${!error && comments.length === 0
        ? html`<p class="muted">
            ${hasCurrentComments(issue)
              ? 'No comments yet'
              : 'Loading comments…'}
          </p>`
        : comments.map(
            (c) =>
              html`<article class="comment-item">
                <div class="comment-header">
                  <span class="comment-author">${c.author || 'Unknown'}</span>
                  <time
                    class="comment-date"
                    title=${formatDateValue(c.created_at)}
                    >${timeAgo(c.created_at)}</time
                  >
                </div>
                <div class="comment-text md">
                  ${guard([c.text], () => renderMarkdown(c.text))}
                </div>
              </article>`
          )}
      <div class="comment-input">
        <textarea
          placeholder="Write a comment"
          aria-label="Write a comment"
          rows="1"
          .value=${comment_text}
          ?disabled=${is_commenting}
          @input=${(/** @type {Event} */ ev) => {
            typed.comment_text = /** @type {HTMLTextAreaElement} */ (
              ev.currentTarget
            ).value;
            doRender();
          }}
          @keydown=${(/** @type {KeyboardEvent} */ ev) => {
            if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
              ev.preventDefault();
              void onCommentSubmit();
            }
          }}
        ></textarea>
        <button
          type="button"
          class="btn primary"
          ?disabled=${is_commenting || !comment_text.trim()}
          @click=${() => void onCommentSubmit()}
        >
          ${is_commenting ? 'Adding…' : 'Comment'}
        </button>
      </div>
    </section>`;
  }

  // --- The whole issue ---

  /**
   * @param {IssueDetail} issue
   */
  function detailTemplate(issue) {
    const dependencies = issue.dependencies || [];
    const dependents = issue.dependents || [];
    /**
     * @param {LinkedIssue} linked
     */
    const is_family = (linked) => linked.dependency_type === 'parent-child';
    const parent = dependencies.find(is_family);
    const waits_for = dependencies.filter((it) => !is_family(it));
    const blocks = dependents.filter((it) => !is_family(it));
    /** @type {('Dependencies' | 'Dependents')[]} */
    const empty_lists = [
      ...(waits_for.length === 0
        ? [/** @type {const} */ ('Dependencies')]
        : []),
      ...(blocks.length === 0 ? [/** @type {const} */ ('Dependents')] : [])
    ];
    return html`
      <div class="panel__body" id="detail-root">
        <div class="detail-head">
          ${parent
            ? html`<p class="detail-parent">
                Part of
                <a
                  href=${issueHref(parent.id)}
                  @click=${(/** @type {MouseEvent} */ ev) =>
                    onLinkClick(ev, issueHref(parent.id))}
                  >${parent.title || parent.id}</a
                >
              </p>`
            : null}
          ${titleTemplate(issue)} ${stateBar(issue)} ${propertiesCard(issue)}
        </div>
        <div class="detail-main">
          ${TEXT_SECTIONS.map((section) => textSection(issue, section))}
          ${childrenCard(dependents.filter(is_family))}
          ${linksCard('Dependencies', waits_for)}
          ${linksCard('Dependents', blocks)} ${addLine(issue, empty_lists)}
          ${commentsTemplate(issue)}
        </div>
        <footer class="detail-foot">
          ${agentCard(issue)} ${datesCard(issue)}
          <div class="detail-foot__actions">
            ${has_jira
              ? html`<button
                  type="button"
                  class="btn btn--quiet jira-push-btn"
                  ?disabled=${is_pushing}
                  @click=${() => pushToJira(issue.id)}
                >
                  ${is_pushing ? 'Sending to Jira…' : 'Send to Jira'}
                </button>`
              : null}
            <button
              type="button"
              class="btn btn--quiet delete-issue-btn"
              @click=${() => delete_dialog.open(issue.id, issue.title || '')}
            >
              Delete issue
            </button>
          </div>
        </footer>
      </div>
    `;
  }

  /**
   * @param {unknown} content
   */
  function renderPlaceholder(content) {
    render(
      html`<div class="panel__body" id="detail-root">${content}</div>`,
      mount_element
    );
  }

  function doRender() {
    if (current) {
      render(keyed(current.id, detailTemplate(current)), mount_element);
      return;
    }
    if (!current_id) {
      renderPlaceholder(html`<p class="muted">No issue selected</p>`);
      return;
    }
    renderPlaceholder(load_error ? errorTemplate(load_error) : skeletonRows(4));
  }

  /**
   * @param {string} message
   */
  function errorTemplate(message) {
    return /not found/i.test(message)
      ? emptyState({
          title: 'This issue does not exist',
          text: `${current_id} was deleted, or it belongs to another workspace.`
        })
      : emptyState({
          title: 'The issue could not be loaded',
          text: message,
          picture: 'worried'
        });
  }

  /** Whether the server says that there is no such issue. */
  function isGone() {
    const store = issue_stores?.getStore?.(`detail:${current_id}`);
    return Boolean(store?.hasSnapshot?.()) && store.snapshot().length === 0;
  }

  /**
   * Take the current issue from the store. A list that arrived without it means
   * that the issue was deleted.
   */
  function refreshFromStore() {
    const list_id = `detail:${current_id}`;
    /** @type {IssueDetail[]} */
    const issues = issue_stores?.snapshotFor?.(list_id) || [];
    const issue = issues.find((it) => it.id === current_id) || issues[0];
    if (issue) {
      current = issue;
    } else if (isGone()) {
      current = null;
      load_error = 'Issue not found';
    }
  }

  const unsubscribe = issue_stores?.subscribe?.(
    (/** @type {string | undefined} */ client_id) => {
      if (
        !current_id ||
        saves.count > 0 ||
        deleting.has(current_id) ||
        (client_id && client_id !== `detail:${current_id}`)
      ) {
        return;
      }
      refreshFromStore();
      doRender();
      void ensureCommentsLoaded(current_id);
    }
  );

  /**
   * @param {string} id
   */
  const typedKey = (id) => `${getWorkspace()}\n${id}`;

  /** Put the typed text of this issue away until it opens again. */
  function leaveIssue() {
    if (!current_id) {
      return;
    }
    if (typed.draft?.text === typed.draft?.before) {
      typed.draft = null;
    }
    typed_by_issue.set(typedKey(current_id), typed);
    if (current && hasUnsavedText(typed)) {
      showToast(`Your text in ${current_id} is kept until you reload the page`);
    }
  }

  return {
    async load(id) {
      leaveIssue();
      current_id = id ? String(id) : null;
      current = null;
      saves = { count: 0, last: Promise.resolve(), saved: {} };
      load_error = '';
      typed =
        (current_id && typed_by_issue.get(typedKey(current_id))) ||
        nothingTyped();
      if (current_id) {
        comments_load_errors.delete(current_id);
        refreshFromStore();
      }
      doRender();
      void ensureCommentsLoaded(current_id);
    },
    /**
     * @param {boolean} is_configured - Whether bd knows a Jira project.
     */
    setJira(is_configured) {
      has_jira = is_configured;
      doRender();
    },
    /**
     * @param {string} id
     * @param {unknown} err
     */
    showError(id, err) {
      if (id === current_id) {
        load_error = errorText(err, 'bd did not answer.');
        doRender();
      }
    },
    clear() {
      leaveIssue();
      current_id = null;
      current = null;
      comments_load_errors.clear();
      doRender();
    },
    destroy() {
      unsubscribe?.();
      delete_dialog.destroy();
      mount_element.replaceChildren();
    }
  };
}
