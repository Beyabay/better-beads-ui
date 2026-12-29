import { render } from 'lit-html';
import { describe, expect, test } from 'vitest';
import {
  hasLiveLease,
  leaseBadge,
  leaseRemainingLabel,
  phaseBadge,
  workgraphMeta
} from './workgraph-badge.js';

const NOW = Date.parse('2026-08-18T12:00:00Z');

/**
 * @param {unknown} template
 */
function rendered(template) {
  const mount = document.createElement('div');
  render(template, mount);
  return mount.querySelector('[role="img"]');
}

describe('utils/workgraph-badge', () => {
  test('reads phase and lease keys off issue metadata', () => {
    const issue = {
      metadata: {
        workgraph_phase: 'implementing',
        workgraph_risk_tier: 'medium',
        lease_holder: 'garen@mbp/1f3a9c2e',
        lease_expires_at: '2026-08-18T12:05:00Z'
      }
    };

    const meta = workgraphMeta(issue);

    expect(meta.phase).toBe('implementing');
    expect(meta.risk_tier).toBe('medium');
    expect(meta.lease_holder).toBe('garen@mbp/1f3a9c2e');
    expect(meta.lease_expires_at_ms).toBe(Date.parse('2026-08-18T12:05:00Z'));
  });

  test('returns null phase for unknown phase values', () => {
    const meta = workgraphMeta({ metadata: { workgraph_phase: 'yolo' } });

    expect(meta.phase).toBe(null);
  });

  test('tolerates missing metadata and numeric round-trips', () => {
    expect(workgraphMeta({}).phase).toBe(null);
    expect(workgraphMeta({ metadata: null }).lease_holder).toBe(null);
    expect(workgraphMeta({ metadata: { lease_holder: 42 } }).lease_holder).toBe(
      '42'
    );
  });

  test('reports a live lease only when the expiry is in the future', () => {
    const live = {
      metadata: {
        lease_holder: 'w',
        lease_expires_at: '2026-08-18T12:05:00Z'
      }
    };
    const expired = {
      metadata: {
        lease_holder: 'w',
        lease_expires_at: '2026-08-18T11:55:00Z'
      }
    };

    expect(hasLiveLease(live, NOW)).toBe(true);
    expect(hasLiveLease(expired, NOW)).toBe(false);
    expect(hasLiveLease({}, NOW)).toBe(false);
  });

  test('treats a holder without a parseable expiry as not held', () => {
    const issue = {
      metadata: { lease_holder: 'w', lease_expires_at: 'garbage' }
    };

    expect(hasLiveLease(issue, NOW)).toBe(false);
  });

  test('formats remaining time compactly', () => {
    expect(leaseRemainingLabel(NOW + 45_000, NOW)).toBe('45s');
    expect(leaseRemainingLabel(NOW + 12 * 60_000, NOW)).toBe('12m');
    expect(leaseRemainingLabel(NOW + 3 * 3_600_000, NOW)).toBe('3h');
    expect(leaseRemainingLabel(NOW + 72 * 3_600_000, NOW)).toBe('3d');
  });

  test('names the phase and the risk', () => {
    const badge = rendered(
      phaseBadge({
        metadata: { workgraph_phase: 'judging', workgraph_risk_tier: 'high' }
      })
    );

    expect(badge?.textContent).toBe('judging');
    expect(badge?.getAttribute('aria-label')).toBe(
      'Workgraph phase: judging (risk high)'
    );
  });

  test('shows no phase without workgraph metadata', () => {
    expect(phaseBadge({})).toBe(null);
    expect(phaseBadge({ metadata: { lease_holder: 'w' } })).toBe(null);
  });

  test('shortens the lease holder and shows the remaining time', () => {
    const badge = rendered(
      leaseBadge(
        {
          metadata: {
            lease_holder: 'workgraph-run/abc123',
            lease_expires_at: '2026-08-18T12:12:00Z'
          }
        },
        NOW
      )
    );

    expect(badge?.textContent?.trim()).toBe('held by workgraph-run for 12m');
    expect(badge?.getAttribute('aria-label')).toBe(
      'Leased by workgraph-run/abc123, 12m remaining'
    );
  });

  test('shows no expired lease', () => {
    const badge = leaseBadge(
      {
        metadata: {
          lease_holder: 'w',
          lease_expires_at: '2026-08-18T11:00:00Z'
        }
      },
      NOW
    );

    expect(badge).toBe(null);
  });
});
