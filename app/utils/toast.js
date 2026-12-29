/**
 * Show a short message at the bottom of the screen.
 *
 * @param {string} text - Message text.
 * @param {'info'|'success'|'error'} [variant] - Visual variant.
 * @param {number} [duration_ms] - Auto-dismiss delay in milliseconds. An error
 * stays longer when the text is long.
 */
export function showToast(text, variant = 'info', duration_ms = 2800) {
  const el = document.createElement('div');
  el.className = `toast toast--${variant}`;
  el.setAttribute('role', variant === 'error' ? 'alert' : 'status');
  el.textContent = text;
  // A modal dialog covers the rest of the page, toasts included.
  const container = document.querySelector('dialog[open]') || document.body;
  container.appendChild(el);
  const reading_ms = variant === 'error' ? text.length * 60 : 0;
  setTimeout(() => el.remove(), Math.max(duration_ms, reading_ms));
}
