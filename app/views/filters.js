import { html } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { readCatalog } from '../data/catalog.js';
import { isLoading } from '../data/subscription-issue-stores.js';
import { closeDialog, openDialog } from '../utils/dialog.js';
import { icon } from '../utils/icons.js';
import { UNASSIGNED } from '../utils/issue-filters.js';
import { typeLabel } from '../utils/issue-type.js';
import { statusLabel, storedStatuses } from '../utils/status.js';

/**
 * @import { AppState, DisplayOptions, Filters, StatePatch } from '../state.js'
 */

/**
 * @typedef {{ getState: () => AppState, setState: (patch: StatePatch) => void }} FilterStore
 */

/** @type {readonly { key: keyof DisplayOptions, label: string }[]} */
const DISPLAY_OPTIONS = [
  { key: 'labels', label: 'Labels' },
  { key: 'due', label: 'Due date' },
  { key: 'updated', label: 'Last change' },
  { key: 'created', label: 'Created' }
];

/** @type {Filters} */
export const NO_FILTERS = {
  status: [],
  search: '',
  type: [],
  label: '',
  assignee: '',
  epic: ''
};

/**
 * @param {Filters} filters
 */
export function hasFilters(filters) {
  return JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
}

/**
 * What the filters of a view leave, in words: one entry for each filter that is
 * on. Only the issues have a status and a type filter, and the epics cannot be
 * narrowed to an epic.
 *
 * @param {Pick<AppState, 'view' | 'filters'>} state
 * @param {(id: string) => string | undefined} [titleOf]
 */
export function activeFilters({ view, filters }, titleOf = () => undefined) {
  const either = (/** @type {string[]} */ names) =>
    names.join(' or ').toLowerCase();
  const { search, label, assignee, epic } = filters;
  const status = view === 'issues' ? filters.status : [];
  const type = view === 'issues' ? filters.type : [];
  return [
    search.trim() && `“${search.trim()}”`,
    status.includes('ready') && 'ready to start',
    either(storedStatuses(status).map((s) => statusLabel(s))),
    either(type.map((t) => typeLabel(t))),
    label && `labelled ${label}`,
    assignee &&
      (assignee === UNASSIGNED ? 'unassigned' : `assigned to ${assignee}`),
    view !== 'epics' && epic && `in ${titleOf(epic) || epic}`,
    status.includes('all') && 'closed ones too'
  ].filter((words) => typeof words === 'string' && words !== '');
}

/** Wide enough to show the filters in the view. Narrower, they are a panel. */
const WIDE = '(min-width: 961px)';

export function isWide() {
  return Boolean(window.matchMedia?.(WIDE).matches);
}

/**
 * @param {() => void} fn - Called when the filters move in or out of the view.
 */
export function onWideChange(fn) {
  window.matchMedia?.(WIDE).addEventListener?.('change', fn);
}

export function openFilters() {
  if (isWide()) {
    /** @type {HTMLInputElement | null} */
    const field = document.querySelector(
      '.route:not([hidden]) .filter-row input'
    );
    field?.focus();
    return;
  }
  /** @type {HTMLDialogElement | null} */
  const panel = document.querySelector('.route:not([hidden]) dialog.filters');
  if (!panel) {
    return;
  }
  openDialog(panel);
  // On a touch screen this would bring up the keyboard, over the filters.
  if (!window.matchMedia?.('(pointer: coarse)').matches) {
    panel.querySelector('input')?.focus();
  }
}

/**
 * Make the Filter button in the header open the filters of each view, and show
 * how many are on.
 *
 * @param {HTMLElement} button
 * @param {FilterStore & { subscribe: (fn: (s: AppState) => void) => unknown }} store
 */
export function connectFilterButton(button, store) {
  let { view } = store.getState();
  const update = () => {
    const state = store.getState();
    const count = activeFilters(state).length;
    button.dataset.count = count > 0 ? String(count) : '';
    button.setAttribute(
      'aria-label',
      count > 0 ? `Filter, ${count} on` : 'Filter'
    );
    if (state.view !== view) {
      view = state.view;
      // An open panel of a view that is gone would still block the page.
      for (const panel of Array.from(
        document.querySelectorAll('dialog.filters[open]')
      )) {
        closeDialog(/** @type {HTMLDialogElement} */ (panel));
      }
    }
  };
  button.addEventListener('click', openFilters);
  store.subscribe(update);
  update();
}

/**
 * @param {Event} ev
 */
function closePanel(ev) {
  const inside = /** @type {HTMLElement} */ (ev.currentTarget);
  const panel = /** @type {HTMLDialogElement} */ (inside.closest('dialog'));
  closeDialog(panel);
}

/**
 * @param {MouseEvent} ev
 */
function onPanelPress(ev) {
  if (ev.target === ev.currentTarget) {
    ev.preventDefault();
    closePanel(ev);
  }
}

/**
 * The first Escape in a search field would only empty it.
 *
 * @param {KeyboardEvent} ev
 */
function onPanelKeydown(ev) {
  if (ev.key === 'Escape') {
    ev.preventDefault();
    ev.stopPropagation();
    closePanel(ev);
  }
}

const FILTER_NAMES = {
  label: 'Label',
  assignee: 'Assignee',
  epic: 'Epic'
};

/**
 * A filter that takes more than one value. It opens in place in the panel, and
 * under its name in the view. `text` is what is picked, and empty when nothing
 * is.
 *
 * @param {{ id: string, name: string, any: string, text: string, body: unknown }} props
 */
export function filterMenu({ id, name, any, text, body }) {
  if (!isWide()) {
    return html`<details class="filter-dropdown ${text ? 'is-active' : ''}">
      <summary class="filter-dropdown__trigger filters__row">
        <span class="filters__name">${name}</span>
        <span class="filters__value">${text || any}</span>
        ${icon('chevron_down')}
      </summary>
      <div class="filter-dropdown__menu">${body}</div>
    </details>`;
  }
  return html`<span class="select-pill ${text ? 'is-active' : ''}">
    <button
      type="button"
      class="select-pill__button"
      popovertarget=${id}
      aria-label=${any === name ? name : `${name}: ${text || any}`}
    >
      ${text || any}
    </button>
    ${icon('chevron_down')}
    <div class="menu" id=${id} popover role="group" aria-label=${name}>
      ${body}
    </div>
  </span>`;
}

/**
 * One filter as a native select, which opens as a picker on phones.
 *
 * @param {{ name: keyof typeof FILTER_NAMES, any: string, title: string, value: string, options: { value: string, text: string }[], onPick: (value: string) => void }} props
 */
export function filterSelect({ name, any, title, value, options, onPick }) {
  if (options.length === 0 && value === '') {
    return null;
  }
  // A picked value stays listed when the workspace no longer has it, so the
  // select always shows what narrows the view.
  const listed =
    value === '' || options.some((o) => o.value === value)
      ? options
      : [{ value, text: value }, ...options];
  const is_wide = isWide();
  return html`<label
    class="${is_wide ? 'select-pill' : 'filters__row'} ${value
      ? 'is-active'
      : ''}"
  >
    ${is_wide
      ? null
      : html`<span class="filters__name">${FILTER_NAMES[name]}</span>`}
    <select
      class="filter-select filter-select--${name}"
      aria-label=${title}
      @change=${(/** @type {Event} */ ev) =>
        onPick(/** @type {HTMLSelectElement} */ (ev.target).value)}
    >
      <option value="" .selected=${live(value === '')}>${any}</option>
      ${listed.map(
        (o) =>
          html`<option value=${o.value} .selected=${live(o.value === value)}>
            ${o.text}
          </option>`
      )}
    </select>
    ${icon('chevron_down')}
  </label>`;
}

/**
 * The filters every view shares. A wide window has them in a row; a narrow one
 * has a line that says what they leave, and the panel behind the Filter button.
 *
 * @param {{
 *   store: FilterStore,
 *   issue_stores: any,
 *   count: number,
 *   noun?: string,
 *   extra?: unknown,
 *   with_epic?: boolean,
 *   search_label?: string
 * }} props - `extra` holds the controls only one view has; `count` is the
 *   number of issues left.
 */
export function filterBar({
  store,
  issue_stores,
  count,
  noun = 'issue',
  extra = null,
  with_epic = true,
  search_label = 'Filter issues'
}) {
  const state = store.getState();
  const { filters, labels, view } = state;
  const catalog = readCatalog(issue_stores);
  const all_labels = [...new Set([...catalog.labels, ...(labels || [])])].sort(
    (a, b) => a.localeCompare(b)
  );
  const words = activeFilters(state, (id) => catalog.get(id)?.title);
  const count_text = `${count} ${count === 1 ? noun : `${noun}s`}`;
  const is_loading = isLoading(issue_stores, `tab:${view}`);
  const clear = () => store.setState({ filters: NO_FILTERS });
  const says_count = html`<p class="visually-hidden" role="status">
    ${is_loading ? '' : count_text}
  </p>`;
  const search = html`<input
    type="search"
    placeholder="Words, a name or an id"
    aria-label=${search_label}
    autocomplete="off"
    spellcheck="false"
    .value=${filters.search}
    @input=${(/** @type {Event} */ ev) =>
      store.setState({
        filters: {
          search: /** @type {HTMLInputElement} */ (ev.target).value
        }
      })}
  />`;
  const controls = html`${extra}
  ${filterSelect({
    name: 'label',
    any: 'Any label',
    title: 'Filter by label',
    value: filters.label,
    options: all_labels.map((value) => ({ value, text: value })),
    onPick: (label) => store.setState({ filters: { label } })
  })}
  ${filterSelect({
    name: 'assignee',
    any: 'Anyone',
    title: 'Filter by assignee',
    value: filters.assignee,
    options: [
      { value: UNASSIGNED, text: 'Unassigned' },
      ...catalog.assignees.map((value) => ({ value, text: value }))
    ],
    onPick: (assignee) => store.setState({ filters: { assignee } })
  })}
  ${with_epic
    ? filterSelect({
        name: 'epic',
        any: 'Any epic',
        title: 'Filter by epic',
        value: filters.epic,
        options: catalog.epics.map((it) => ({
          value: it.id,
          text: it.title || it.id
        })),
        onPick: (epic) => store.setState({ filters: { epic } })
      })
    : null}`;

  if (isWide()) {
    return html`${says_count}
      <div class="filter-row" role="group" aria-label="Filter">
        ${search} ${controls}
        ${words.length > 0
          ? html`<button
              type="button"
              class="link-button"
              aria-label="Clear the filters"
              @click=${() => {
                clear();
                openFilters();
              }}
            >
              Clear
            </button>`
          : null}
      </div>
      ${view === 'board'
        ? null
        : filterMenu({
            id: `${noun}-show`,
            name: 'Show',
            any: 'Show',
            text: '',
            body: displayOptions(store)
          })}`;
  }

  return html`${says_count}
    ${words.length > 0
      ? html`<p class="filters-note">
          <span class="filters-note__words"
            >${words[0] === 'closed ones too'
              ? 'Closed ones too'
              : `Only ${words.join(', ')}`}</span
          >
          <button
            type="button"
            class="link-button"
            aria-label="Clear the filters"
            @click=${() => {
              clear();
              document.getElementById('filter-btn')?.focus();
            }}
          >
            Clear
          </button>
        </p>`
      : null}
    <dialog
      class="filters"
      aria-label="Filter"
      @mousedown=${onPanelPress}
      @keydown=${onPanelKeydown}
    >
      <div class="filters__panel">
        <header class="filters__head">
          <p class="filters__title" tabindex="-1" autofocus>Filter</p>
          <button
            type="button"
            class="icon-button"
            aria-label="Close"
            title="Close (Esc)"
            @click=${closePanel}
          >
            ${icon('close')}
          </button>
        </header>
        <div class="filters__body">
          ${search}
          <div class="filters__rows">${controls}</div>
          ${view === 'board' ? null : displayOptions(store)}
        </div>
        <footer class="filters__foot">
          ${words.length > 0
            ? html`<button
                type="button"
                class="btn btn--quiet filters__clear"
                @click=${(/** @type {Event} */ ev) => {
                  const button = /** @type {HTMLElement} */ (ev.currentTarget);
                  const title = button
                    .closest('dialog')
                    ?.querySelector('.filters__title');
                  clear();
                  /** @type {HTMLElement | undefined} */ (title)?.focus();
                }}
              >
                Clear
              </button>`
            : null}
          <button type="button" class="btn primary" @click=${closePanel}>
            Show ${count_text}
          </button>
        </footer>
      </div>
    </dialog>`;
}

/**
 * What a row of a list shows besides its title.
 *
 * @param {FilterStore} store
 */
function displayOptions(store) {
  const { display } = store.getState();
  return html`<fieldset class="filters__show">
    <legend class="filters__name">Show</legend>
    ${DISPLAY_OPTIONS.map(
      ({ key, label }) =>
        html`<label class="filters__option">
          <input
            type="checkbox"
            .checked=${display[key]}
            @change=${(/** @type {Event} */ ev) =>
              store.setState({
                display: {
                  [key]: /** @type {HTMLInputElement} */ (ev.target).checked
                }
              })}
          />
          ${label}
        </label>`
    )}
  </fieldset>`;
}
