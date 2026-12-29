/**
 * Checks for what clients send.
 *
 * @import { SubscriptionSpec } from './subscriptions.js'
 */

/** The last moment a `Date` can hold. */
const LAST_DATE_MS = 8.64e15;

/** A message that breaks the protocol. Its text goes to the client. */
export class BadRequest extends Error {}

/**
 * An id that `bd` does not read as a flag. Only {@link issueId} makes one.
 *
 * @typedef {string & { readonly brand: 'IssueId' }} IssueId
 */

/**
 * @param {unknown} value
 * @param {string} [name] - What the message calls it.
 * @returns {IssueId}
 */
export function issueId(value, name = 'id') {
  const id = nonEmptyText(value, name);
  if (id.startsWith('-')) {
    throw new BadRequest(`${name} must not start with a dash`);
  }
  return /** @type {IssueId} */ (id);
}

/**
 * @param {unknown} value
 * @param {string} name
 */
export function text(value, name) {
  if (typeof value !== 'string') {
    throw new BadRequest(`${name} must be a string`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {string} The text without the space around it.
 */
export function nonEmptyText(value, name) {
  const trimmed = text(value, name).trim();
  if (trimmed.length === 0) {
    throw new BadRequest(`${name} must not be empty`);
  }
  return trimmed;
}

/**
 * @param {unknown} value
 * @param {readonly string[]} allowed
 * @param {string} name
 */
export function oneOf(value, allowed, name) {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new BadRequest(`${name} must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} name
 */
function flag(value, name) {
  if (typeof value !== 'boolean') {
    throw new BadRequest(`${name} must be a boolean`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} name
 */
function epochMs(value, name) {
  if (typeof value !== 'number' || !(value >= 0 && value <= LAST_DATE_MS)) {
    throw new BadRequest(`${name} must be a time in epoch ms`);
  }
  return value;
}

/**
 * The lists a client can follow, with the params each one takes.
 *
 * @type {Record<string, Record<string, (value: unknown, name: string) => string | number | boolean>>}
 */
const LIST_PARAMS = {
  'all-issues': { closed: flag, full: flag, parent: issueId },
  epics: {},
  'blocked-issues': {},
  'status-blocked-issues': {},
  'ready-issues': {},
  'in-progress-issues': {},
  'closed-issues': { since: epochMs },
  'custom-status-issues': {},
  'issue-detail': { id: issueId }
};

/**
 * Check a `subscribe-list` payload.
 *
 * @param {Record<string, unknown>} payload
 * @returns {{ id: string, spec: SubscriptionSpec }}
 */
export function parseSubscribeList(payload) {
  const id = text(payload.id, 'id');
  if (id.length === 0) {
    throw new BadRequest('id must not be empty');
  }
  const type = oneOf(payload.type, Object.keys(LIST_PARAMS), 'type');
  const { params = {} } = payload;
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw new BadRequest('params must be an object');
  }
  if (type === 'issue-detail' && !('id' in params)) {
    throw new BadRequest('params.id is missing');
  }
  /** @type {NonNullable<SubscriptionSpec['params']>} */
  const parsed = {};
  for (const [name, value] of Object.entries(params)) {
    if (!Object.hasOwn(LIST_PARAMS[type], name)) {
      throw new BadRequest(`type ${type} does not take params.${name}`);
    }
    const param = LIST_PARAMS[type][name](value, `params.${name}`);
    // Off is the default, and the default has one key.
    if (param !== false) {
      parsed[name] = param;
    }
  }
  const has_params = Object.keys(parsed).length > 0;
  return { id, spec: { type, params: has_params ? parsed : undefined } };
}
