import { describe, expect, test } from 'vitest';
import { workspaceName, workspaceNames } from './workspace-name.js';

describe('utils/workspace-name', () => {
  test.each([
    ['/home/mia/shop', 'shop'],
    ['/home/mia/shop/', 'shop'],
    ['C:\\work\\shop', 'shop'],
    ['/', 'Unknown']
  ])('names %s by its folder', (path, name) => {
    expect(workspaceName(path)).toBe(name);
  });

  test('tells folders of the same name apart by the folder above', () => {
    const names = workspaceNames(['/work/shop', '/old/shop', '/work/blog']);

    expect([...names.values()]).toEqual(['work/shop', 'old/shop', 'blog']);
  });
});
