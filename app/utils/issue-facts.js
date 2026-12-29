import { daysAgo, describeDue } from './dates.js';
import { isDoneStatus } from './status.js';
import { hasLiveLease, workgraphMeta } from './workgraph-badge.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** More blockers than this only make the line longer. */
const MAX_BLOCKERS = 2;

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
 * Whether an issue deserves the red mark.
 *
 * @param {FactIssue} issue
 */
export function isUrgent(issue) {
  return isCritical(issue) || isLate(issue);
}

/**
 * The issues another one waits for, without the project name they share.
 *
 * @param {string} id
 * @param {string[]} blockers
 */
function waitsFor(id, blockers) {
  const project = id.slice(0, id.lastIndexOf('-') + 1);
  const names = blockers
    .slice(0, MAX_BLOCKERS)
    .map((it) => (it.startsWith(project) ? it.slice(project.length) : it));
  const others = blockers.length - names.length;
  return `waits for ${names.join(', ')}${others > 0 ? ` and ${others} more` : ''}`;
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
    const due = new Date(issue.due_at || '');
    const days = Math.round((daysAgo(0) - daysAgo(0, due)) / DAY_MS);
    facts.push(`${days} ${days === 1 ? 'day' : 'days'} late`);
  }
  if (blockers.length > 0) {
    facts.push(waitsFor(issue.id, blockers));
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
  const due = describeDue(issue.due_at, false);
  // Yesterday, Today and Tomorrow are lower case after a word, months are not.
  const day = due?.text.replace(/^(Y|To)/, (start) => start.toLowerCase());
  return [issue.assignee?.trim(), day && `due ${day}`, ...(issue.labels || [])]
    .filter(Boolean)
    .join(', ');
}
