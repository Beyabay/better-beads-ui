import { describe, expect, test } from 'vitest';
import { isUrgent, issueDetails, issueFacts } from './issue-facts.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * @param {number} days
 */
function dueIn(days) {
  return new Date(Date.now() + days * DAY_MS).toISOString();
}

describe('utils/issue-facts', () => {
  test('says nothing about an issue that needs no attention', () => {
    const issue = { id: 'UI-1', status: 'open', priority: 1, due_at: dueIn(9) };

    expect(issueFacts(issue)).toEqual([]);
    expect(isUrgent(issue)).toBe(false);
  });

  test.each([
    [{ priority: 0 }, 'critical'],
    [{ due_at: dueIn(-1) }, '1 day late'],
    [{ due_at: dueIn(-12) }, '12 days late']
  ])('marks %o as urgent, and says why', (fields, fact) => {
    const issue = { id: 'UI-1', status: 'open', ...fields };

    expect(issueFacts(issue)).toEqual([fact]);
    expect(isUrgent(issue)).toBe(true);
  });

  test('is calm about finished work', () => {
    const issue = {
      id: 'UI-1',
      status: 'closed',
      priority: 0,
      due_at: dueIn(-3)
    };

    expect(issueFacts(issue)).toEqual([]);
    expect(isUrgent(issue)).toBe(false);
  });

  test.each([
    [['my-app-a1'], 'waits for a1'],
    [['my-app-a1', 'other-b2'], 'waits for a1 and other-b2'],
    [
      ['my-app-1', 'my-app-2', 'my-app-3', 'my-app-4'],
      'waits for 1, 2 and 2 more'
    ]
  ])('names the blockers %j', (blockers, fact) => {
    expect(issueFacts({ id: 'my-app-c3' }, blockers)).toEqual([fact]);
  });

  test('joins the person, the due date and the labels', () => {
    const issue = {
      id: 'UI-1',
      assignee: 'mia',
      due_at: dueIn(1),
      labels: ['web', 'api']
    };

    expect(issueDetails(issue)).toBe('mia, due tomorrow, web, api');
    expect(issueDetails({ id: 'UI-2' })).toBe('');
  });
});
