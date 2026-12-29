import { describe, expect, test } from 'vitest';
import {
  agoWords,
  describeDue,
  dueWords,
  formatDateValue,
  timeAgo,
  toDateInput
} from './dates.js';

const NOW = new Date(2026, 5, 15, 12).getTime();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * @param {number} days
 * @param {number} [hour]
 */
function dayFromNow(days, hour = 9) {
  return new Date(2026, 5, 15 + days, hour).toISOString();
}

describe('utils/dates', () => {
  test('formats a timestamp and an ISO string alike', () => {
    const iso = '2026-06-15T12:00:00Z';

    const text = formatDateValue(iso);

    expect(text).toContain('2026');
    expect(text).toContain('15');
    expect(formatDateValue(Date.parse(iso))).toBe(text);
  });

  test.each([null, undefined, '', 0, 'soon', '0001-01-01T00:00:00Z'])(
    'treats %j as no date',
    (value) => {
      expect(formatDateValue(value)).toBe('');
      expect(timeAgo(value, NOW)).toBe('');
      expect(toDateInput(value)).toBe('');
      expect(describeDue(value, false, NOW)).toBeNull();
    }
  );

  test.each([
    [30_000, 'now'],
    [-HOUR, 'now'],
    [5 * MINUTE, '5m'],
    [59 * MINUTE, '59m'],
    [3 * HOUR, '3h'],
    [2 * DAY, '2d'],
    [30 * DAY, '30d']
  ])('says how long ago %d ms is', (ms, text) => {
    expect(timeAgo(NOW - ms, NOW)).toBe(text);
  });

  test('shows a date after 30 days, with the year when it is another one', () => {
    expect(timeAgo(NOW - 40 * DAY, NOW)).toMatch(/\d/);
    expect(timeAgo(NOW - 40 * DAY, NOW)).not.toContain('2026');
    expect(timeAgo(NOW - 400 * DAY, NOW)).toContain('2025');
  });

  test.each([
    [-1, 'Yesterday', 'late'],
    [0, 'Today', 'soon'],
    [1, 'Tomorrow', 'soon']
  ])('describes a due date %d days away', (days, text, urgency) => {
    expect(describeDue(dayFromNow(days), false, NOW)).toEqual({
      text,
      urgency
    });
  });

  test('goes by the day, not by the hour', () => {
    expect(describeDue(dayFromNow(0, 1), false, NOW)?.text).toBe('Today');
    expect(describeDue(dayFromNow(1, 1), false, NOW)?.text).toBe('Tomorrow');
  });

  test('takes its time with a date further away', () => {
    expect(describeDue(dayFromNow(9), false, NOW)?.urgency).toBe('later');
  });

  test('never calls finished work late', () => {
    expect(describeDue(dayFromNow(-9), true, NOW)?.urgency).toBe('later');
  });

  test('writes the local day for a date input', () => {
    expect(toDateInput(new Date(2026, 0, 5, 23, 30).getTime())).toBe(
      '2026-01-05'
    );
    expect(toDateInput(new Date(2026, 0, 5, 0, 30).getTime())).toBe(
      '2026-01-05'
    );
  });
});

describe('utils/dates: words', () => {
  const now = new Date(2026, 11, 29, 12).getTime();
  /** @param {number} days */
  const inDays = (days) => new Date(2026, 11, 29 + days, 9).getTime();

  test.each([
    [-3, '3 days late'],
    [-1, '1 day late'],
    [0, 'due today'],
    [1, 'due tomorrow'],
    [20, 'due Jan 18']
  ])('says when work due in %i days is due', (days, words) => {
    expect(dueWords(inDays(days), false, now)).toBe(words);
  });

  test('gives a far date without its day', () => {
    expect(dueWords(inDays(500), false, now)).toBe('due May 2028');
  });

  test('says how long ago something happened', () => {
    expect(agoWords(now, now)).toBe('just now');
    expect(agoWords(inDays(-3), now)).toBe('3d ago');
    expect(agoWords(inDays(-40), now)).toBe('Nov 19');
    expect(agoWords(null, now)).toBe('');
  });
});
