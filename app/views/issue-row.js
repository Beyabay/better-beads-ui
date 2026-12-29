/**
 * @import { SortColumn } from '../data/sort.js'
 * @import { DisplayOptions } from '../state.js'
 */
import { html } from 'lit-html';
import { DEFAULT_DISPLAY } from '../state.js';
import {
  dueChip,
  labelChip,
  quietWords,
  waitsForWords
} from '../utils/badges.js';
import { agoWords, formatDateValue } from '../utils/dates.js';
import { errorText } from '../utils/errors.js';
import { icon } from '../utils/icons.js';
import {
  prioritySelect,
  statusSelect,
  typeSelect
} from '../utils/inline-selects.js';
import { issueId } from '../utils/issue-id.js';
import { isDoneStatus } from '../utils/status.js';
import { showToast } from '../utils/toast.js';
import { leaseBadge, phaseBadge } from '../utils/workgraph-badge.js';

/**
 * @typedef {{ id: string, title?: string, status?: string, priority?: number, issue_type?: string, assignee?: string, labels?: string[], due_at?: string, created_at?: number, updated_at?: number, dependencies?: { depends_on_id: string, type: string }[], dependent_count?: number, metadata?: Record<string, unknown> | null }} IssueRowData
 */

/** The links that keep an issue from being ready, by their type in bd. */
const BLOCKING_LINKS = ['blocks', 'conditional-blocks', 'waits-for'];

/**
 * The columns of a row, in the order it fills them. Only a screen reader gets
 * their names.
 *
 * @type {readonly { label: string, sorts: readonly SortColumn[] }[]}
 */
export const ROW_COLUMNS = [
  { label: 'Status', sorts: ['status'] },
  { label: 'Title', sorts: ['title'] },
  { label: 'ID', sorts: ['id'] },
  { label: 'Priority', sorts: ['priority'] },
  { label: 'Type', sorts: ['type'] },
  { label: 'Details', sorts: ['deps', 'created', 'updated'] },
  { label: 'Assignee', sorts: ['assignee'] }
];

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
 * Create the row renderer shared by the Issues list and the Epics view: the
 * bead, the title, and a few quiet words. Every field can be changed in place;
 * the priority and the type appear when the row is pointed at or has the focus,
 * unless they matter.
 *
 * @param {{
 *   hrefFor: (id: string) => string,
 *   navigate: (id: string) => void,
 *   send: (type: string, payload?: unknown) => Promise<unknown>,
 *   requestRender: () => void,
 *   getSelectedId?: () => string | null,
 *   getDisplay?: () => DisplayOptions,
 *   getSortColumn?: () => SortColumn | undefined,
 *   isOpen?: (id: string) => boolean,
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
    getSortColumn = () => undefined,
    isOpen = () => true,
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
      data-suggest=${field === 'assignee' ? 'assignees' : ''}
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
    return html`<a
        class="row-title__link"
        href=${hrefFor(it.id)}
        @click=${onTitleClick(it.id)}
        >${title}</a
      ><button
        type="button"
        class="icon-button row-title__edit"
        title="Rename"
        aria-label="Rename ${it.id}"
        @click=${(/** @type {Event} */ ev) =>
          setEditing(`${it.id}:title`, ev, it.title)}
      >
        ${icon('edit')}
      </button>`;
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
      class="editable ${it.assignee ? '' : 'is-unset'}"
      @click=${(/** @type {Event} */ ev) =>
        setEditing(`${it.id}:assignee`, ev, it.assignee)}
    >
      <span class="visually-hidden">Assignee: </span
      ><span class="text-truncate">${it.assignee || 'Unassigned'}</span>
    </button>`;
  }

  /**
   * What matters about an issue, and what the person chose to see.
   *
   * @param {IssueRowData} it
   */
  function wordsOf(it) {
    const display = getDisplay();
    const sort_column = getSortColumn();
    const blockers = isDoneStatus(it.status || '')
      ? []
      : (it.dependencies || [])
          .filter((link) => BLOCKING_LINKS.includes(link.type))
          .map((link) => link.depends_on_id)
          .filter(isOpen);
    return [
      display.due ? dueChip(it) : null,
      waitsForWords(it.id, blockers),
      sort_column === 'deps' && it.dependent_count
        ? `blocks ${it.dependent_count}`
        : null,
      phaseBadge(it),
      leaseBadge(it),
      ...(display.labels ? (it.labels || []).map((l) => labelChip(l)) : []),
      display.created || sort_column === 'created'
        ? timeWords('created', it.created_at)
        : null,
      display.updated || sort_column === 'updated'
        ? timeWords('changed', it.updated_at)
        : null
    ].filter(Boolean);
  }

  /**
   * @param {string} verb
   * @param {number | undefined} value
   */
  function timeWords(verb, value) {
    const words = agoWords(value);
    return words
      ? html`<span title=${formatDateValue(value)}>${verb} ${words}</span>`
      : null;
  }

  /**
   * @param {IssueRowData} it
   */
  return function rowTemplate(it) {
    is_rendering = true;
    queueMicrotask(() => {
      is_rendering = false;
    });
    const sort_column = getSortColumn();
    const words = wordsOf(it);
    /**
     * @param {string} name
     * @param {boolean} is_shown - Whether it is there before the row is used.
     */
    const cell = (name, is_shown) => `cell-${name} ${is_shown ? 'says' : ''}`;
    return html`<tr
      role="row"
      class="${row_class} ${getSelectedId() === it.id ? 'selected' : ''}"
      data-issue-id=${it.id}
      tabindex="-1"
      @click=${onRowClick(it.id)}
    >
      <td role="gridcell" class="cell-status">
        ${statusSelect(it.status, onSelect(it.id, 'status'))}
      </td>
      <td role="gridcell" class="cell-title">${titleCell(it)}</td>
      <td role="gridcell" class="cell-id">${issueId(it.id)}</td>
      <td role="gridcell" class=${cell('priority', it.priority === 0)}>
        ${prioritySelect(it.priority, onSelect(it.id, 'priority'))}
      </td>
      <td role="gridcell" class=${cell('type', sort_column === 'type')}>
        ${typeSelect(it.issue_type, onSelect(it.id, 'issue_type'))}
      </td>
      <td role="gridcell" class=${cell('words', words.length > 0)}>
        <span>${quietWords(words)}</span>
      </td>
      <td role="gridcell" class=${cell('assignee', Boolean(it.assignee))}>
        ${assigneeCell(it)}
      </td>
    </tr>`;
  };
}
