/**
 * The message of a failed request, which is what bd printed when bd failed.
 *
 * @param {unknown} err
 * @param {string} fallback
 */
export function errorText(err, fallback) {
  const message = /** @type {{ message?: unknown } | null} */ (err)?.message;
  return typeof message === 'string' && message.trim() !== ''
    ? message.trim()
    : fallback;
}
