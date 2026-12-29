import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createFroggorStage, momentFor } from './froggor-stage.js';

/**
 * @param {string[]} ids
 */
function openIssues(ids) {
  const issues = ids.map((id) => ({ id }));
  return /** @type {any} */ ({
    issues,
    get: (/** @type {string} */ id) => issues.find((it) => it.id === id)
  });
}

describe('views/froggor-stage: momentFor', () => {
  test.each([
    ['closing one of two', 'A', 'closed', ['A', 'B'], 'eat'],
    ['closing the last one', 'A', 'closed', ['A'], 'all-done'],
    ['opening a closed one', 'A', 'open', ['B'], 'hiccup'],
    ['starting an open one', 'A', 'in_progress', ['A', 'B'], null],
    ['closing a closed one', 'A', 'closed', ['B'], null]
  ])('%s', (_name, id, status, open_ids, moment) => {
    expect(momentFor(id, status, openIssues(open_ids))).toBe(moment);
  });
});

describe('views/froggor-stage: play', () => {
  const shown = () =>
    Array.from(document.querySelectorAll('.froggor-moment img'), (it) =>
      it.getAttribute('src')?.replace(/\?.*/, '')
    );

  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useFakeTimers();
    // The turns of the tests before this one are over.
    vi.setSystemTime(Date.now() + 60_000);
    return () => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    };
  });

  test('shows one moment at a time and then goes away', () => {
    const stage = createFroggorStage(document.body);

    stage.play('eat');
    stage.play('hiccup');
    expect(shown()).toEqual(['./froggor/eat.svg']);

    vi.advanceTimersByTime(10_000);
    expect(shown()).toEqual([]);

    stage.play('hiccup');
    expect(shown()).toEqual(['./froggor/hiccup.svg']);
  });

  test('stays away for people who switched motion off', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const stage = createFroggorStage(document.body);

    stage.play('eat');

    expect(shown()).toEqual([]);
  });
});
