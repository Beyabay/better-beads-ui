/**
 * @typedef {{ ok: false, error: { code: string, message: string, details?: Record<string, unknown> } }} Failure
 * @typedef {{ ok: true, value: unknown } | Failure} HandlerResult - What a
 *   client gets as the answer to a message.
 */

/**
 * The failure of a `bd` call, in the words of `bd`.
 *
 * @param {string | undefined} stderr
 * @returns {Failure}
 */
export function bdFailure(stderr) {
  return {
    ok: false,
    error: { code: 'bd_error', message: stderr || 'bd failed' }
  };
}
