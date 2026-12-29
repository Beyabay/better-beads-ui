import { html } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { readCatalog } from '../data/catalog.js';
import { icon } from '../utils/icons.js';
import { UNASSIGNED } from '../utils/issue-filters.js';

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
 * Close every open menu, except the one an event came from.
 *
 * @param {Event} ev
 */
function closeMenus(ev) {
  const target = /** @type {Node} */ (ev.target);
  for (const menu of Array.from(
    document.querySelectorAll('details.menu[open]')
  )) {
    // Pressing a label in the menu focuses the nearest parent that can have it.
    const is_around = ev.type === 'focusin' && target.contains(menu);
    if (!menu.contains(target) && !is_around) {
      menu.removeAttribute('open');
    }
  }
}

/** A menu keeps this distance from the end of the view. */
const MENU_MARGIN = 8;
const MENU_MIN_HEIGHT = 160;

/**
 * Let a menu that opens scroll when the view ends before it does.
 *
 * @param {Event} ev
 */
function fitMenu(ev) {
  const menu = /** @type {HTMLElement} */ (ev.target);
  const app = document.getElementById('app');
  /** @type {HTMLElement | null} */
  const panel = menu.querySelector('.menu__panel');
  if (!app || !panel || !menu.matches('details.menu[open]')) {
    return;
  }
  // The navigation of a phone covers the padding.
  const bottom =
    app.getBoundingClientRect().bottom -
    parseFloat(getComputedStyle(app).paddingBottom);
  const room = bottom - panel.getBoundingClientRect().top - MENU_MARGIN;
  Object.assign(panel.style, {
    maxHeight: `${Math.max(MENU_MIN_HEIGHT, room)}px`,
    overflowY: 'auto',
    overscrollBehavior: 'contain'
  });
}

if (typeof document !== 'undefined') {
  // This event does not bubble.
  document.addEventListener('toggle', fitMenu, true);
  document.addEventListener('pointerdown', closeMenus);
  document.addEventListener('focusin', closeMenus);
  document.addEventListener('keydown', (ev) => {
    const menu = document.querySelector('details.menu[open]');
    if (ev.key === 'Escape' && menu) {
      ev.preventDefault();
      menu.removeAttribute('open');
      menu.querySelector('summary')?.focus();
    }
  });
}

/**
 * Fold the filters in or out on a phone. A wide screen always shows them.
 *
 * @param {Event} ev
 */
function toggleControls(ev) {
  const button = /** @type {HTMLElement} */ (ev.currentTarget);
  const is_open = button.closest('.filters')?.classList.toggle('is-open');
  button.setAttribute('aria-expanded', String(Boolean(is_open)));
}

/**
 * One filter as a native select, which opens as a picker on phones.
 *
 * @param {{ name: 'label' | 'assignee' | 'epic' | 'sort', any: string, title: string, value: string, options: { value: string, text: string }[], onPick: (value: string) => void }} props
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
  return html`<span
    class="select-pill select-pill--${name} ${value ? 'is-active' : ''}"
  >
    <select
      class="filter-select filter-select--${name}"
      aria-label=${title}
      title=${title}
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
  </span>`;
}

/**
 * The filters every view shares, as a row of controls. On a phone the row is
 * folded behind a button.
 *
 * @param {{
 *   store: FilterStore,
 *   issue_stores: any,
 *   count: number,
 *   noun?: string,
 *   extra?: unknown,
 *   extra_active?: number,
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
  extra_active = 0,
  with_epic = true,
  search_label = 'Filter issues'
}) {
  const { filters, labels, display } = store.getState();
  const catalog = readCatalog(issue_stores);
  const all_labels = [...new Set([...catalog.labels, ...(labels || [])])].sort(
    (a, b) => a.localeCompare(b)
  );
  const active =
    extra_active +
    [filters.label, filters.assignee, with_epic && filters.epic].filter(Boolean)
      .length;

  return html`<div class="filters" role="search">
    <span class="filters__search">
      ${icon('search')}
      <input
        type="search"
        placeholder=${search_label}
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
      />
    </span>
    <button
      type="button"
      class="btn filters__toggle"
      aria-expanded="false"
      @click=${toggleControls}
    >
      ${icon('sliders')} Filters
      ${active > 0 ? html`<span class="count-dot">${active}</span>` : null}
    </button>
    <div class="filters__controls">
      ${extra}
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
        : null}
      ${active > 0 || filters.search
        ? html`<button
            type="button"
            class="btn btn--quiet filters__clear"
            @click=${() => store.setState({ filters: NO_FILTERS })}
          >
            Clear
          </button>`
        : null}
    </div>
    <span class="filters__count" role="status"
      >${count} ${count === 1 ? noun : `${noun}s`}</span
    >
    ${displayMenu(display, (patch) => store.setState({ display: patch }))}
  </div>`;
}

/**
 * @param {DisplayOptions} display
 * @param {(patch: Partial<DisplayOptions>) => void} onChange
 */
function displayMenu(display, onChange) {
  return html`<details class="menu menu--right filters__display">
    <summary class="btn btn--icon" title="Choose what to show">
      ${icon('sliders')}<span class="visually-hidden">Display options</span>
    </summary>
    <div class="menu__panel">
      <div class="menu__title">Show</div>
      ${DISPLAY_OPTIONS.map(
        ({ key, label }) =>
          html`<label class="menu__option">
            <input
              type="checkbox"
              .checked=${display[key]}
              @change=${(/** @type {Event} */ ev) =>
                onChange({
                  [key]: /** @type {HTMLInputElement} */ (ev.target).checked
                })}
            />
            ${label}
          </label>`
      )}
    </div>
  </details>`;
}
