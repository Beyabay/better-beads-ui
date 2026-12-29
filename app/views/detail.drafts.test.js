import { describe, expect, test, vi } from 'vitest';
import { createTestIssueStores } from '../test-stores.js';
import { createDetailView } from './detail.js';

/** @type {HTMLElement} */
let mount;

const ISSUES = [
  { id: 'UI-1', title: 'One', status: 'open', description: 'First' },
  { id: 'UI-2', title: 'Two', status: 'open', description: 'Second' }
];

/**
 * A view with UI-1 open. As in the app, the list of an issue starts after its
 * panel opens, and ends when the panel leaves it.
 *
 * @param {(type: string, payload: any) => Promise<unknown>} [reply]
 */
async function openFirst(reply = async () => null) {
  document.body.innerHTML = '<div id="mount"></div>';
  mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
  const issue_stores = createTestIssueStores();
  const send = vi.fn((type, payload) =>
    type === 'get-comments' ? Promise.resolve([]) : reply(type, payload)
  );
  const view = createDetailView(mount, send, undefined, issue_stores);
  let open_id = '';

  /**
   * @param {string} id
   * @param {any} [issue]
   */
  const open = async (id, issue = ISSUES.find((it) => it.id === id)) => {
    void view.load(id);
    issue_stores.unregister(open_id);
    open_id = `detail:${id}`;
    issue_stores.storeOf(open_id).applyPush({
      type: 'snapshot',
      id: open_id,
      revision: 1,
      issues: [issue]
    });
    await settle();
  };
  await open('UI-1');
  return { view, open, send, issue_stores };
}

/**
 * @template {HTMLElement} [T=HTMLInputElement]
 * @param {string} name - The accessible name.
 */
function named(name) {
  return /** @type {T} */ (mount.querySelector(`[aria-label="${name}"]`));
}

/**
 * @param {string} name
 * @param {string} text
 */
function type(name, text) {
  const field = named(name);
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * @param {string} text
 */
function button(text) {
  return /** @type {HTMLButtonElement} */ (
    Array.from(mount.querySelectorAll('button')).find(
      (it) => it.textContent?.trim() === text
    )
  );
}

function toasts() {
  return Array.from(
    document.querySelectorAll('.toast'),
    (it) => it.textContent
  );
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const KEPT = 'Your text in UI-1 is kept until you reload the page';

describe('text typed into an issue', () => {
  test('is there again after another issue was open', async () => {
    const { open } = await openFirst();
    named('Edit description').click();
    type('Description', 'First, longer');
    type('Write a comment', 'Half a thought');
    type('Add label', 'web');

    await open('UI-2');

    expect(named('Description')).toBeNull();
    expect(named('Write a comment').value).toBe('');
    expect(named('Add label').value).toBe('');

    await open('UI-1');

    expect(named('Description').value).toBe('First, longer');
    expect(named('Write a comment').value).toBe('Half a thought');
    expect(named('Add label').value).toBe('web');
  });

  test('is there again after the panel was closed, which says so once', async () => {
    const { view, open } = await openFirst();
    named('Edit title').click();
    type('Title', 'One and a half');
    type('Write a comment', 'Half a thought');

    view.clear();
    view.clear();

    expect(toasts()).toEqual([KEPT]);

    await open('UI-1');

    expect(named('Title').value).toBe('One and a half');
  });

  test('is not mentioned when nothing was changed', async () => {
    const { view, open } = await openFirst();
    named('Edit description').click();
    type('Description', 'Changed');
    type('Description', 'First');

    view.clear();

    expect(toasts()).toEqual([]);

    await open('UI-1');

    expect(named('Description')).toBeNull();
  });

  test('is not sent when it is the same as before the edit', async () => {
    const { send, issue_stores } = await openFirst();
    named('Edit description').click();
    issue_stores.storeOf('detail:UI-1').applyPush({
      type: 'upsert',
      id: 'detail:UI-1',
      revision: 2,
      issue: { ...ISSUES[0], description: 'Changed by an agent' }
    });
    await settle();

    button('Save').click();
    await settle();

    expect(send.mock.calls.map(([sent]) => sent)).not.toContain('edit-text');
    expect(mount.textContent).toContain('Changed by an agent');
  });

  test('stays open when a save of another issue ends', async () => {
    /** @type {(issue: unknown) => void} */
    let answer = () => {};
    const { open } = await openFirst(
      () => new Promise((resolve) => (answer = resolve))
    );
    named('Edit description').click();
    type('Description', 'First, saved late');
    button('Save').click();
    await settle();

    await open('UI-2');
    named('Edit description').click();
    type('Description', 'Second, still typing');
    answer({ ...ISSUES[0], description: 'First, saved late' });
    await settle();

    expect(named('Description').value).toBe('Second, still typing');
    expect(button('Save').disabled).toBe(false);

    await open('UI-1');

    expect(named('Description')).toBeNull();
    expect(toasts()).toEqual([
      'Your text in UI-2 is kept until you reload the page'
    ]);
  });
});

/**
 * @param {string} key
 * @param {KeyboardEventInit} [options]
 */
function press(key, options) {
  document.activeElement?.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...options
    })
  );
}

describe('the focus after an edit', () => {
  /**
   * The server saves what it is sent.
   *
   * @param {string} _type
   * @param {any} payload
   */
  const saveAll = async (_type, payload) => ({
    ...ISSUES[0],
    ...('assignee' in payload
      ? { assignee: payload.assignee }
      : { [payload.field]: payload.value })
  });

  test('goes to the edit button when the edit is cancelled', async () => {
    await openFirst();
    named('Edit title').click();

    press('Escape');

    expect(document.activeElement).toBe(named('Edit title'));
  });

  test('goes to the edit button when the edit is saved', async () => {
    await openFirst(saveAll);
    named('Edit title').click();
    named('Title').value = 'One, renamed';

    press('Enter');
    await settle();

    expect(document.activeElement).toBe(named('Edit title'));
  });

  test('goes to the button that adds a text, and to the assignee', async () => {
    await openFirst();
    button('Notes').click();
    press('Escape');

    expect(document.activeElement).toBe(button('Notes'));

    button('Assignee: Unassigned').click();
    press('Escape');

    expect(document.activeElement).toBe(button('Assignee: Unassigned'));
  });

  test('stays where somebody moved it while the edit was being saved', async () => {
    await openFirst(saveAll);
    named('Edit title').click();
    named('Title').value = 'One, renamed';

    press('Enter');
    named('Write a comment').focus();
    await settle();

    expect(document.activeElement).toBe(named('Write a comment'));
  });
});

describe('the due date', () => {
  /**
   * Pick dates that are answered by hand.
   */
  async function openWithDue() {
    /** @type {((err: Error) => void)[]} */
    const refusals = [];
    const { open } = await openFirst(
      () => new Promise((_resolve, reject) => refusals.push(reject))
    );
    await open('UI-1', { ...ISSUES[0], due_at: '2027-01-05' });
    const pick = (/** @type {string} */ date) => {
      named('Due date').value = date;
      named('Due date').dispatchEvent(new Event('change'));
    };
    const refuse = async () => {
      await settle();
      refusals.shift()?.(new Error('refused'));
      await settle();
    };
    return { pick, refuse };
  }

  test('shows the saved date again when the new one is refused', async () => {
    const { pick, refuse } = await openWithDue();
    pick('2027-02-01');

    await refuse();

    expect(named('Due date').value).toBe('2027-01-05');
  });

  test('keeps a newer date when an earlier one is refused', async () => {
    const { pick, refuse } = await openWithDue();
    pick('2027-02-01');
    pick('2027-03-01');

    await refuse();

    expect(named('Due date').value).toBe('2027-03-01');
  });
});

test('Enter that accepts a word of the keyboard does not save', async () => {
  const { send } = await openFirst();
  named('Edit title').click();
  type('Title', '日本');

  press('Enter', { isComposing: true });
  press('Escape', { isComposing: true });
  await settle();

  expect(send.mock.calls.map(([sent]) => sent)).not.toContain('edit-text');
  expect(named('Title').value).toBe('日本');
});

test('a title pasted from several lines is saved as one line', async () => {
  const { send } = await openFirst();
  named('Edit title').click();
  type('Title', 'One\n  and a half');

  press('Enter');
  await settle();

  expect(send).toHaveBeenCalledWith('edit-text', {
    id: 'UI-1',
    field: 'title',
    value: 'One and a half'
  });
});

describe('a folded form', () => {
  const fold = () =>
    /** @type {HTMLDetailsElement} */ (
      named('Issue this one waits for').closest('details')
    );

  test('opens with the focus in its field', async () => {
    await openFirst();

    fold().querySelector('summary')?.click();

    expect(fold().open).toBe(true);
    expect(document.activeElement).toBe(named('Issue this one waits for'));
  });

  test('closes with Escape, and leaves the panel open', async () => {
    await openFirst();
    fold().open = true;
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true
    });

    named('Issue this one waits for').dispatchEvent(escape);

    expect(fold().open).toBe(false);
    expect(escape.defaultPrevented).toBe(true);
  });

  test('does not open the form beside it when its link is saved', async () => {
    await openFirst(async () => ({
      ...ISSUES[0],
      dependencies: [{ id: 'UI-7' }]
    }));
    fold().open = true;
    named('Issue this one waits for').value = 'UI-7';

    named('Issue this one waits for').form?.requestSubmit();
    await settle();

    expect(mount.textContent).toContain('UI-7');
    expect(mount.querySelector('details[open]')).toBeNull();
  });

  test('is closed and empty for the next issue', async () => {
    const { open } = await openFirst();
    fold().open = true;
    named('Issue this one waits for').value = 'UI-7';

    await open('UI-2');

    expect(fold().open).toBe(false);
    expect(named('Issue this one waits for').value).toBe('');
  });
});
