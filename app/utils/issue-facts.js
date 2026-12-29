import { waitsForWords } from './badges.js';
import { describeDue, dueWords } from './dates.js';
import { isDoneStatus } from './status.js';
import { hasLiveLease, workgraphMeta } from './workgraph-badge.js';

/**
 * @typedef {{ id: string, status?: string, priority?: number, due_at?: string, assignee?: string, labels?: string[], metadata?: Record<string, unknown> | null }} FactIssue
 */

/**
 * @param {FactIssue} issue
 */
function isCritical(issue) {
  return issue.priority === 0 && !isDoneStatus(issue.status || '');
}

/**
 * @param {FactIssue} issue
 */
function isLate(issue) {
  const is_done = isDoneStatus(issue.status || '');
  return describeDue(issue.due_at, is_done)?.urgency === 'late';
}

/**
 * @param {FactIssue} issue
 */
export function isUrgent(issue) {
  return isCritical(issue) || isLate(issue);
}

/**
 * What somebody has to know about an issue before they open it, in words.
 *
 * @param {FactIssue} issue
 * @param {string[]} [blockers] - Ids of the issues it waits for.
 * @returns {string[]}
 */
export function issueFacts(issue, blockers = []) {
  const facts = [];
  if (isCritical(issue)) {
    facts.push('critical');
  }
  if (isLate(issue)) {
    facts.push(dueWords(issue.due_at, false));
  }
  const waits = waitsForWords(issue.id, blockers);
  if (waits) {
    facts.push(waits);
  }
  const { phase, lease_holder } = workgraphMeta(issue);
  if (phase) {
    facts.push(phase);
  }
  if (lease_holder && hasLiveLease(issue)) {
    facts.push(`held by ${lease_holder.split('/')[0]}`);
  }
  return facts;
}

/**
 * Who has an issue, when it is due and its labels, in words.
 *
 * @param {FactIssue} issue
 */
export function issueDetails(issue) {
  return [
    issue.assignee?.trim(),
    dueWords(issue.due_at, false),
    ...(issue.labels || [])
  ]
    .filter(Boolean)
    .join(', ');
}
