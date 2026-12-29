/**
 * @import { DisplayOptions } from '../state.js'
 */
import { html } from 'lit-html';
import { DEFAULT_DISPLAY } from '../state.js';
import { avatar, dueChip, labelChip } from '../utils/badges.js';
import { formatDateValue, timeAgo } from '../utils/dates.js';
import { errorText } from '../utils/errors.js';
import { icon } from '../utils/icons.js';
import {
  prioritySelect,
  statusSelect,
  typeSelect
} from '../utils/inline-selects.js';
import { issueId } from '../utils/issue-id.js';
import { showToast } from '../utils/toast.js';
import { leaseBadge, phaseBadge } from '../utils/workgraph-badge.js';

/**
 * @typedef {{ id: string, title?: string, status?: string, priority?: number, issue_type?: string, assignee?: string, labels?: string[], due_at?: string, created_at?: number, updated_at?: number, dependency_count?: number, dependent_count?: number, metadata?: Record<string, unknown> | null }} IssueRowData
 */

/**
 * The request that saves each field a row can change.
 *
 * @type {Record<'title' | 'assignee' | 'status' | 'priority' | 'issue_type', (value: string) => [string, Record<string, unknown>]>}
 */
const UPDATES = {
  title: (value) => ['edit-text', { field: 'title', value }],
  assignee: (assignee) => ['update-assignee', { assignee }],
  status: (status) => ['update-status', { status }],
  priority: (value) => ['update-priority', { priority: Number(value) }],
  issue_type: (type) => ['update-type', { type }]
};

/**
 * Create the row renderer shared by the Issues list and the Epics view. Every
 * field can be changed in place.
 *
 * @param {{
 *   hrefFor: (id: string) => string,
 *   navigate: (id: string) => void,
 *   send: (type: string, payload?: unknown) => Promise<unknown>,
 *   requestRender: () => void,
 *   getSelectedId?: () => string | null,
 *   getDisplay?: () => DisplayOptions,
 *   row_class?: string
 * }} options
 */
export function createIssueRowRenderer(options) {
  const {
    hrefFor,
    navigate,
    send,
    requestRender,
    getSelectedId = () => null,
    getDisplay = () => DEFAULT_DISPLAY,
    row_class = 'issue-row'
  } = options;

  /**
   * @param {string} id
   * @param {keyof typeof UPDATES} field
   * @param {string} value
   */
  async function update(id, field, value) {
    const [type, payload] = UPDATES[field](value);
    try {
      await send(type, { id, ...payload });
    } catch (err) {
      showToast(errorText(err, 'The change was not saved'), 'error');
      requestRender();
    }
  }

  /** The cell being typed in, as `<id>:<field>`, and its text at the start. */
  let editing = '';
  let text_before = '';
  let is_rendering = false;

  /**
   * @param {string} cell
   * @param {Event} [ev]
   * @param {string} [text]
   */
  function setEditing(cell, ev, text = '') {
    ev?.stopPropagation();
    ev?.preventDefault();
    editing = cell;
    text_before = text;
    requestRender();
    if (cell) {
      /** @type {HTMLInputElement | null} */
      const input = document.querySelector('input.inline-edit');
      input?.focus();
      input?.select();
    }
  }

  /**
   * @param {string} id
   * @param {'title' | 'assignee'} field
   */
  function textInput(id, field) {
    const cell = `${id}:${field}`;
    /**
     * @param {HTMLInputElement} input
     */
    const save = async (input) => {
      if (editing !== cell) {
        return;
      }
      const next = input.value.trim();
      if (next !== text_before && (field === 'assignee' || next)) {
        await update(id, field, next);
      }
      if (editing === cell) {
        setEditing('');
      }
    };
    return html`<input
      type="text"
      class="inline-edit"
      aria-label="Edit ${field}"
      list=${field === 'assignee' ? 'known-assignees' : ''}
      .value=${text_before}
      @click=${(/** @type {Event} */ ev) => ev.stopPropagation()}
      @keydown=${(/** @type {KeyboardEvent} */ ev) => {
        ev.stopPropagation();
        if (ev.key === 'Escape') {
          setEditing('', ev);
        } else if (ev.key === 'Enter' && !ev.isComposing) {
          void save(/** @type {HTMLInputElement} */ (ev.currentTarget));
        }
      }}
      @blur=${(/** @type {Event} */ ev) => {
        const input = /** @type {HTMLInputElement} */ (ev.currentTarget);
        if (is_rendering) {
          // Its row moved, which takes the focus away. Nobody left the field.
          queueMicrotask(() => input.focus());
        } else {
          void save(input);
        }
      }}
    />`;
  }

  /**
   * @param {string} id
   * @param {'priority'|'status'|'issue_type'} key
   * @returns {(ev: Event) => Promise<void>}
   */
  function onSelect(id, key) {
    return (ev) =>
      update(
        id,
        key,
        /** @type {HTMLSelectElement} */ (ev.currentTarget).value
      );
  }

  /**
   * @param {string} id
   * @returns {(ev: MouseEvent) => void}
   */
  function onRowClick(id) {
    return (ev) => {
      const el = /** @type {HTMLElement} */ (ev.target);
      if (!el.closest('input, select, button, a')) {
        navigate(id);
      }
    };
  }

  /**
   * A plain click opens the issue here; with a modifier key the browser opens
   * the link in a tab of its own.
   *
   * @param {string} id
   * @returns {(ev: MouseEvent) => void}
   */
  function onTitleClick(id) {
    return (ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) {
        return;
      }
      ev.preventDefault();
      navigate(id);
    };
  }

  /**
   * @param {IssueRowData} it
   */
  function titleCell(it) {
    const title = it.title || '(no title)';
    if (editing === `${it.id}:title`) {
      return textInput(it.id, 'title');
    }
    const display = getDisplay();
    return html`<div class="row-title">
      <a
        class="row-title__link"
        href=${hrefFor(it.id)}
        @click=${onTitleClick(it.id)}
        >${title}</a
      >
      <button
        type="button"
        class="icon-button row-title__edit"
        title="Rename"
        aria-label="Rename ${it.id}"
        @click=${(/** @type {Event} */ ev) =>
          setEditing(`${it.id}:title`, ev, it.title)}
      >
        ${icon('edit')}
      </button>
      <span class="chips">
        ${phaseBadge(it)} ${leaseBadge(it)} ${display.due ? dueChip(it) : null}
        ${display.labels
          ? (it.labels || []).map((label) => labelChip(label))
          : null}
      </span>
    </div>`;
  }

  /**
   * @param {IssueRowData} it
   */
  function assigneeCell(it) {
    if (editing === `${it.id}:assignee`) {
      return textInput(it.id, 'assignee');
    }
    return html`<button
      type="button"
      class="editable text-truncate ${it.assignee ? '' : 'muted'}"
      @click=${(/** @type {Event} */ ev) =>
        setEditing(`${it.id}:assignee`, ev, it.assignee)}
    >
      ${avatar(it.assignee, true)}<span class="visually-hidden">Assignee: </span
      ><span class="cell-assignee__name text-truncate"
        >${it.assignee || 'Unassigned'}</span
      >
    </button>`;
  }

  /**
   * @param {IssueRowData} it
   */
  function depsCell(it) {
    const waits_for = it.dependency_count || 0;
    const blocks = it.dependent_count || 0;
    return html`${waits_for > 0
      ? html`<span
          class="dep-count"
          title="Waits for ${waits_for} ${waits_for === 1 ? 'issue' : 'issues'}"
          >${icon('arrow_up')}${waits_for}</span
        >`
      : null}${blocks > 0
      ? html`<span
          class="dependent-count"
          title="${blocks} ${blocks === 1
            ? 'issue waits'
            : 'issues wait'} for this"
          >${icon('arrow_down')}${blocks}</span
        >`
      : null}`;
  }

  /**
   * @param {string} name
   * @param {number | undefined} value
   */
  function timeCell(name, value) {
    return html`<td
      role="gridcell"
      class="cell-time"
      title="${name} ${formatDateValue(value)}"
    >
      ${timeAgo(value)}
    </td>`;
  }

  /**
   * @param {IssueRowData} it
   */
  return function rowTemplate(it) {
    is_rendering = true;
    queueMicrotask(() => {
      is_rendering = false;
    });
    const display = getDisplay();
    return html`<tr
      role="row"
      class="${row_class} ${getSelectedId() === it.id ? 'selected' : ''}"
      data-issue-id=${it.id}
      tabindex="-1"
      @click=${onRowClick(it.id)}
    >
      <td role="gridcell" class="cell-id mono">${issueId(it.id)}</td>
      <td role="gridcell" class="cell-type">
        ${typeSelect(it.issue_type, onSelect(it.id, 'issue_type'))}
      </td>
      <td role="gridcell" class="cell-title">${titleCell(it)}</td>
      <td role="gridcell" class="cell-status">
        ${statusSelect(it.status, onSelect(it.id, 'status'))}
      </td>
      <td role="gridcell" class="cell-assignee">${assigneeCell(it)}</td>
      <td role="gridcell" class="cell-priority">
        ${prioritySelect(it.priority, onSelect(it.id, 'priority'))}
      </td>
      <td role="gridcell" class="cell-deps">${depsCell(it)}</td>
      ${display.created ? timeCell('Created', it.created_at) : null}
      ${display.updated ? timeCell('Updated', it.updated_at) : null}
    </tr>`;
  };
}

/**
 * The columns a row fills, in the order it fills them.
 *
 * @param {DisplayOptions} display
 */
export function rowColumns(display) {
  return [
    { column: /** @type {const} */ ('id'), label: 'ID' },
    { column: /** @type {const} */ ('type'), label: 'Type' },
    { column: /** @type {const} */ ('title'), label: 'Title' },
    { column: /** @type {const} */ ('status'), label: 'Status' },
    { column: /** @type {const} */ ('assignee'), label: 'Assignee' },
    { column: /** @type {const} */ ('priority'), label: 'Priority' },
    { column: /** @type {const} */ ('deps'), label: 'Links' },
    ...(display.created
      ? [{ column: /** @type {const} */ ('created'), label: 'Created' }]
      : []),
    ...(display.updated
      ? [{ column: /** @type {const} */ ('updated'), label: 'Updated' }]
      : [])
  ];
}
