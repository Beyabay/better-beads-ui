/**
 * How the texts of an issue reach bd.
 */
import { beforeEach, expect, test, vi } from 'vitest';
import { requestOnce } from '../test/ws-client.js';
import { bdKnowsFlag, runBd, runBdJson } from './bd.js';

vi.mock('./bd.js', () => ({
  bdKnowsFlag: vi.fn(),
  runBd: vi.fn(),
  runBdJson: vi.fn()
}));

beforeEach(() => {
  vi.mocked(bdKnowsFlag).mockReset().mockResolvedValue(true);
  vi.mocked(runBd)
    .mockReset()
    .mockResolvedValue({ code: 0, stdout: '', stderr: '' });
  vi.mocked(runBdJson).mockResolvedValue({
    code: 0,
    stdoutJson: [{ id: 'UI-1' }]
  });
});

/**
 * @param {string} field
 * @param {string} value
 */
async function editText(field, value) {
  const reply = await requestOnce('edit-text', { id: 'UI-1', field, value });
  expect(reply.ok).toBe(true);
  const [args, options] = vi.mocked(runBd).mock.calls[0];
  return { flags: args.slice(2), input: options?.input };
}

test.each([
  ['title', '--title'],
  ['acceptance', '--acceptance-criteria']
])('%s is an argument of bd', async (field, flag) => {
  const { flags, input } = await editText(field, '-');

  expect(flags).toEqual([flag, '-']);
  expect(input).toBeUndefined();
});

test.each([
  ['description', '--body-file'],
  ['design', '--design-file']
])(
  '%s is the input of bd, so it may be long or a dash',
  async (field, flag) => {
    const { flags, input } = await editText(field, '-');

    expect(flags).toEqual([flag, '-']);
    expect(input).toBe('-');
  }
);

test.each([
  ['description', '--description'],
  ['design', '--design']
])('%s can be emptied', async (field, flag) => {
  const { flags, input } = await editText(field, '');

  expect(flags).toEqual([flag, '']);
  expect(input).toBeUndefined();
});

test.each([
  { does: 'replaces', value: 'New', flags: ['--notes', 'New', '--force'] },
  { does: 'clears', value: '', flags: ['--clear-notes'] }
])('$does notes with a bd that protects them', async ({ value, flags }) => {
  expect((await editText('notes', value)).flags).toEqual(flags);
});

test.each(['New', ''])('sets notes to "%s" with an older bd', async (value) => {
  vi.mocked(bdKnowsFlag).mockResolvedValue(false);

  expect((await editText('notes', value)).flags).toEqual(['--notes', value]);
});
