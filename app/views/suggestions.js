import { html, render } from 'lit-html';
import { readCatalog } from '../data/catalog.js';
import { matchesSearch } from '../utils/issue-filters.js';

const MAX_SHOWN = 8;
const LIST_ID = 'suggestions';

/**
 * @typedef {{ value: string, title?: string }} Suggestion
 */

/**
 * Suggest names while somebody types an issue, a label or an assignee. An input
 * asks for them with `data-suggest`.
 *
 * @param {any} issue_stores
 */
export function connectSuggestions(issue_stores) {
  const list = document.createElement('div');
  list.id = LIST_ID;
  list.className = 'menu suggestions';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Suggestions');
  list.setAttribute('popover', 'manual');

  /** @type {HTMLInputElement | null} */
  let input = null;
  /** @type {Suggestion[]} */
  let shown = [];
  let active = -1;

  /**
   * The part of the text that is being typed. Labels are separated by commas.
   *
   * @param {HTMLInputElement} field
   */
  function typedPart(field) {
    const start =
      field.dataset.suggest === 'labels' ? field.value.lastIndexOf(',') + 1 : 0;
    return {
      before: field.value.slice(0, start),
      text: field.value.slice(start)
    };
  }

  /**
   * @param {HTMLInputElement} field
   * @param {string} text
   * @returns {Suggestion[]}
   */
  function suggestionsFor(field, text) {
    const { issues, labels, assignees } = readCatalog(issue_stores);
    if (field.dataset.suggest === 'issues') {
      return issues
        .filter((it) => matchesSearch(it, text))
        .map((it) => ({ value: it.id, title: it.title }));
    }
    const names = field.dataset.suggest === 'labels' ? labels : assignees;
    const taken = typedPart(field)
      .before.split(',')
      .map((name) => name.trim());
    const wanted = text.trim().toLowerCase();
    return names
      .filter((it) => !taken.includes(it) && it.toLowerCase().includes(wanted))
      .map((value) => ({ value }));
  }

  /**
   * @param {HTMLInputElement} field
   * @param {string} text - What to look for.
   */
  function open(field, text) {
    if (field !== input) {
      close();
    }
    shown = suggestionsFor(field, text).slice(0, MAX_SHOWN);
    if (shown.length === 0 || (shown.length === 1 && shown[0].value === text)) {
      close();
      return;
    }
    active = -1;
    if (field !== input) {
      input = field;
      field.style.setProperty('anchor-name', '--suggest');
      field.setAttribute('role', 'combobox');
      field.setAttribute('aria-controls', LIST_ID);
      field.setAttribute('aria-expanded', 'true');
      // Outside an open dialog nothing can be pressed.
      (field.closest('dialog') || document.body).append(list);
      list.showPopover?.();
    }
    draw();
  }

  function close() {
    if (!input) {
      return;
    }
    input.style.removeProperty('anchor-name');
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    input = null;
    list.remove();
  }

  function draw() {
    render(
      shown.map(
        ({ value, title }, i) =>
          html`<div
            id="suggestion-${i}"
            class="suggestions__option"
            role="option"
            aria-selected=${i === active}
            @click=${() => pick(value)}
          >
            ${title || value}${title
              ? html`<span class="suggestions__id">${value}</span>`
              : null}
          </div>`
      ),
      list
    );
    if (active >= 0) {
      input?.setAttribute('aria-activedescendant', `suggestion-${active}`);
    } else {
      input?.removeAttribute('aria-activedescendant');
    }
  }

  /**
   * @param {string} value
   */
  function pick(value) {
    const field = input;
    if (!field) {
      return;
    }
    const { before } = typedPart(field);
    field.value = before ? `${before} ${value}` : value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  }

  /**
   * @param {Event} ev
   */
  const fieldOf = (ev) =>
    ev.target instanceof HTMLInputElement && ev.target.dataset.suggest
      ? ev.target
      : null;

  // Before the handlers of the input, which save on Enter and leave on Escape.
  document.addEventListener(
    'keydown',
    (ev) => {
      if (!input || ev.target !== input || ev.isComposing) {
        return;
      }
      const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (step) {
        // -1 is the text itself.
        const places = shown.length + 1;
        active = ((active + 1 + step + places) % places) - 1;
        draw();
      } else if (ev.key === 'Enter' && active >= 0 && !ev.ctrlKey) {
        pick(shown[active].value);
      } else if (ev.key === 'Escape') {
        close();
      } else {
        return;
      }
      ev.preventDefault();
      ev.stopImmediatePropagation();
    },
    true
  );
  document.addEventListener('input', (ev) => {
    const field = fieldOf(ev);
    if (field) {
      open(field, typedPart(field).text);
    }
  });
  document.addEventListener('focusin', (ev) => {
    const field = fieldOf(ev);
    if (field && field.dataset.suggest !== 'issues') {
      open(field, '');
    }
  });
  document.addEventListener('focusout', close);
  // The field keeps the focus, so it does not save before the press counts.
  list.addEventListener('mousedown', (ev) => ev.preventDefault());
}
