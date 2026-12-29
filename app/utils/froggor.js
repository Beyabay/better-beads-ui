/**
 * Froggor, the mascot. His pictures live in `app/froggor`. All of them have the
 * same size and the same place to stand, so one can follow another.
 */

/** How long the pictures take that play once. */
const LENGTHS_MS = {
  'wait-over': 870,
  gulp: 1885,
  eat: 2475,
  'all-done': 4030,
  hiccup: 2610,
  'small-boing': 495
};

/** @typedef {keyof typeof LENGTHS_MS} Moment */

let plays = 0;
let busy_until = 0;

/**
 * @param {string} name
 */
export function froggorPicture(name) {
  return `./froggor/${name}.svg`;
}

/**
 * A picture that starts from the beginning. Without a new address the browser
 * goes on where it left off the last time.
 *
 * @param {string} name
 */
export function freshFroggorPicture(name) {
  plays += 1;
  return `${froggorPicture(name)}?${plays}`;
}

/**
 * @param {Moment} name
 */
export function lengthOf(name) {
  return LENGTHS_MS[name];
}

/**
 * Ask to play a moment. There is one Froggor, so he does one thing at a time,
 * and none at all for people who switched motion off.
 *
 * @param {Moment} name
 * @returns {number} How long it takes in milliseconds, 0 when he is not free.
 */
export function takeMoment(name) {
  const is_still = window.matchMedia?.(
    '(prefers-reduced-motion: reduce)'
  ).matches;
  if (is_still || Date.now() < busy_until) {
    return 0;
  }
  busy_until = Date.now() + LENGTHS_MS[name];
  return LENGTHS_MS[name];
}
