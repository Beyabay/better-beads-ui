/**
 * @typedef {{ id: string, title?: string, status?: string, priority?: number, issue_type?: string, created_at?: number, updated_at?: number, closed_at?: number }} IssueLite
 */

/**
 * @typedef {{
 *   snapshotFor: (client_id: string) => any[],
 *   subscribeFor: (client_ids: string | string[], fn: (client_id: string) => void) => () => void,
 *   getStore?: (client_id: string) => { hasSnapshot?: () => boolean } | null
 * }} IssueStores
 */

/**
 * The issues of several lists, each once.
 *
 * @param {readonly (readonly IssueLite[])[]} lists
 * @returns {IssueLite[]}
 */
export function unionOf(lists) {
  const by_id = new Map(lists.flat().map((issue) => [issue.id, issue]));
  return [...by_id.values()];
}
