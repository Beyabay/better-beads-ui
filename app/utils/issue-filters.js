import { matchesLabel } from './label-filter.js';

/**
 * @import { Filters } from '../state.js'
 */

/** The assignee filter for issues nobody is assigned to. */
export const UNASSIGNED = '(unassigned)';

/**
 * @typedef {{ id: string, title?: string, assignee?: string, labels?: string[], issue_type?: string, parent?: string }} FilterableIssue
 */

/**
 * @param {FilterableIssue} issue
 * @param {string} assignee - A name, `UNASSIGNED`, or empty for anyone.
 */
export function matchesAssignee(issue, assignee) {
  if (assignee === '') {
    return true;
  }
  const actual = (issue.assignee || '').trim();
  return assignee === UNASSIGNED ? actual === '' : actual === assignee;
}

/**
 * Whether an issue is the epic or below it. A child names its parent, and the
 * id of a nested child starts with the id of the epic.
 *
 * @param {FilterableIssue} issue
 * @param {string} epic - An epic id, or empty for any.
 * @param {string} [parent] - The parent, for lists that do not carry it.
 */
export function matchesEpic(issue, epic, parent = issue.parent) {
  return (
    epic === '' ||
    issue.id === epic ||
    parent === epic ||
    issue.id.startsWith(`${epic}.`)
  );
}

/**
 * Whether every word of a search is in the id, title, labels or assignee.
 *
 * @param {FilterableIssue} issue
 * @param {string} search
 */
export function matchesSearch(issue, search) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return true;
  }
  const text = [
    issue.id,
    issue.title || '',
    issue.assignee || '',
    ...(Array.isArray(issue.labels) ? issue.labels : [])
  ]
    .join('\n')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * Narrow a list to the filters every view shares: search, label, assignee and
 * epic.
 *
 * @template {FilterableIssue} T
 * @param {T[]} issues
 * @param {Partial<Filters>} filters
 * @param {(id: string) => string | undefined} [parentOf] - Looks up the parent
 * of an issue whose list does not carry it.
 * @returns {T[]}
 */
export function applyFilters(issues, filters, parentOf = () => undefined) {
  const { search = '', label = '', assignee = '', epic = '' } = filters;
  if (!search && !label && !assignee && !epic) {
    return issues;
  }
  return issues.filter(
    (it) =>
      matchesLabel(it, label) &&
      matchesAssignee(it, assignee) &&
      matchesEpic(it, epic, it.parent ?? parentOf(it.id)) &&
      matchesSearch(it, search)
  );
}
