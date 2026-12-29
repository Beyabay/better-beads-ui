import { render } from 'lit-html';
import { describe, expect, test } from 'vitest';
import {
  avatar,
  dueChip,
  priorityBadge,
  statusBadge,
  typeBadge
} from './badges.js';

/**
 * @param {unknown} template
 */
function rendered(template) {
  const mount = document.createElement('div');
  render(template, mount);
  return mount;
}

/**
 * @param {unknown} template
 */
function nameOf(template) {
  return rendered(template)
    .querySelector('[role="img"]')
    ?.getAttribute('aria-label');
}

describe('utils/badges', () => {
  test.each([
    ['open', 'Open'],
    ['in_progress', 'In progress'],
    ['hooked', 'Hooked'],
    ['awaiting-owner', 'Awaiting owner']
  ])('names the status %s', (status, label) => {
    const badge = statusBadge(status);

    expect(rendered(badge).textContent?.trim()).toBe(label);
    expect(nameOf(badge)).toBe(`Status: ${label}`);
  });

  test('names the type and the priority', () => {
    expect(nameOf(typeBadge('bug'))).toBe('Issue type: Bug');
    expect(nameOf(typeBadge(undefined))).toBe('Issue type: unknown');
    expect(nameOf(priorityBadge(0))).toBe('Priority: Critical');
    expect(nameOf(priorityBadge(undefined))).toBe('Priority: Medium');
  });

  test('renders a custom type as text rather than HTML', () => {
    const mount = rendered(typeBadge('<img src=x onerror=alert(1)>'));

    expect(mount.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(mount.querySelector('img')).toBeNull();
  });

  test.each([
    ['mia', 'MI'],
    ['mia.stone', 'MS'],
    ['Ben Ali Omar', 'BA']
  ])('shortens %s to %s', (name, initials) => {
    expect(rendered(avatar(name)).textContent?.trim()).toBe(initials);
    expect(nameOf(avatar(name))).toBe(`Assigned to ${name}`);
  });

  test('shows nothing for a missing person or due date', () => {
    expect(avatar('  ')).toBeNull();
    expect(dueChip({})).toBeNull();
  });
});
