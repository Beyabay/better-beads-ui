import { html, render } from 'lit-html';
import { describe, expect, test } from 'vitest';
import { createIssueRowRenderer } from './issue-row.js';

/**
 * Render one issue row into a table body and return it.
 *
 * @param {import('./issue-row.js').IssueRowData} it
 * @returns {HTMLElement}
 */
function renderRow(it) {
  document.body.innerHTML = '<table><tbody id="tb"></tbody></table>';
  const tbody = /** @type {HTMLElement} */ (document.getElementById('tb'));
  const rowTemplate = createIssueRowRenderer({
    hrefFor: (id) => `#/issues?issue=${id}`,
    navigate: () => {},
    send: async () => null,
    requestRender: () => {}
  });
  render(html`${rowTemplate(it)}`, tbody);
  return tbody;
}

describe('views/issue-row workgraph metadata', () => {
  test('renders phase and lease badges in the title cell', () => {
    const tbody = renderRow({
      id: 'WG-1',
      title: 'wg issue',
      status: 'in_progress',
      priority: 1,
      issue_type: 'task',
      metadata: {
        workgraph_phase: 'judging',
        lease_holder: 'workgraph-run/abc123',
        lease_expires_at: new Date(Date.now() + 10 * 60_000).toISOString()
      }
    });

    const phase = tbody.querySelector('.wg-badge--phase');
    const lease = tbody.querySelector('.wg-badge--lease');

    expect(phase?.textContent).toBe('judging');
    expect(lease?.textContent).toContain('workgraph-run');
  });

  test('renders no badges without workgraph metadata', () => {
    const tbody = renderRow({
      id: 'PLAIN-1',
      title: 'plain',
      status: 'open',
      priority: 2,
      issue_type: 'task'
    });

    expect(tbody.querySelector('.wg-badge')).toBe(null);
  });
});

describe('views/issue-row quiet words', () => {
  /**
   * @param {Partial<import('./issue-row.js').IssueRowData>} it
   */
  function wordsOf(it) {
    const row = renderRow({ id: 'app-sync.4', title: 'Plain', ...it });
    return row.querySelector('.cell-words')?.textContent?.trim();
  }

  test('names the open issues a row waits for, without the shared prefix', () => {
    const dependencies = [
      { depends_on_id: 'app-sync', type: 'parent-child' },
      { depends_on_id: 'app-sync.2', type: 'blocks' },
      { depends_on_id: 'other-1', type: 'blocks' }
    ];

    expect(wordsOf({ dependencies })).toBe('waits for sync.2 and other-1');
    expect(wordsOf({ dependencies, status: 'closed' })).toBe('');
  });

  test('says that an issue is late, but not a closed one', () => {
    const due_at = new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString();

    expect(wordsOf({ due_at })).toBe('2 days late');
    expect(wordsOf({ due_at, status: 'closed' })).toMatch(/^due /);
  });

  test('keeps the quiet words short for an ordinary issue', () => {
    expect(wordsOf({ labels: ['web'], updated_at: Date.now() })).toBe('');
  });
});
