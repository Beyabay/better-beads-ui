/** Keys that move between rows, and by how much. */
const ROW_KEYS = new Map([
  ['ArrowDown', 1],
  ['j', 1],
  ['ArrowUp', -1],
  ['k', -1]
]);

/**
 * Move the keyboard focus between the rows of a view, and open the focused one
 * with Enter.
 *
 * A row is a table row, or an element around a link that has the issue id.
 *
 * @param {HTMLElement} mount_element
 * @param {string} row_selector
 * @param {(id: string) => void} open
 */
export function listenForRowKeys(mount_element, row_selector, open) {
  /**
   * From a control inside a cell the focus goes to the same control of the
   * other row.
   *
   * @param {HTMLElement} from
   * @param {number} step
   */
  function moveFocus(from, step) {
    /** @type {HTMLElement[]} */
    const rows = Array.from(mount_element.querySelectorAll(row_selector));
    const index = rows.findIndex((row) => row.contains(from));
    const next =
      rows[index >= 0 ? index + step : step > 0 ? 0 : rows.length - 1];
    if (!next) {
      return;
    }
    if (!(next instanceof HTMLTableRowElement)) {
      /** @type {HTMLElement | null} */ (
        next.querySelector('[data-issue-id]')
      )?.focus();
      return;
    }
    const cell = from.closest('td');
    const control = cell
      ? /** @type {HTMLElement | null} */ (
          next.cells[cell.cellIndex]?.querySelector('a, button, select')
        )
      : null;
    (control || next).focus();
  }

  mount_element.addEventListener('keydown', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    const step = ROW_KEYS.get(ev.key);
    if (target.closest('input, select, textarea, thead, .filters')) {
      return;
    }
    if (step && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      moveFocus(target, step);
    } else if (ev.key === 'Enter' && target.matches('tr[data-issue-id]')) {
      ev.preventDefault();
      open(target.dataset.issueId || '');
    }
  });
}
