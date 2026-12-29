/**
 * The messages that change issues.
 *
 * @import { HandlerResult } from './results.js'
 * @import { IssueId } from './validators.js'
 * @import { Workspace } from './workspaces.js'
 */
import { SETTABLE_STATUSES } from '../app/protocol.js';
import { ISSUE_TYPES } from '../app/utils/issue-type.js';
import { bdKnowsFlag, getGitUserName, runBd } from './bd.js';
import { dueValue } from './due.js';
import { jiraPull, jiraPush } from './jira.js';
import { bdFailure } from './results.js';
import { getCustomStatuses } from './statuses.js';
import {
  BadRequest,
  issueId,
  nonEmptyText,
  oneOf,
  text
} from './validators.js';

/** How long an edit waits for the watcher to report it, in ms. */
const EDIT_REFRESH_MS = 500;

/**
 * One call of `bd` and the answer to it: the issue `id`, or what `reply` makes
 * of the output.
 *
 * @typedef {{
 *   args: string[],
 *   input?: string,
 *   timeout_ms?: number,
 *   id?: IssueId,
 *   reply?: (output: { stdout: string, stderr: string }, workspace: Workspace) => HandlerResult | Promise<HandlerResult>
 * }} Write
 */

/**
 * Turns the payload of a message into a call of `bd`, or throws a
 * {@link BadRequest}.
 *
 * @typedef {(payload: Record<string, unknown>, options: { cwd: string }) => Write | Promise<Write>} WriteValidator
 */

/** @type {Map<string, WriteValidator>} */
export const WRITES = new Map(
  /** @type {[string, WriteValidator][]} */ ([
    ['create-issue', createIssue],
    [
      'delete-issue',
      (payload) => {
        const id = issueId(payload.id);
        return {
          args: ['delete', id, '--force'],
          reply: () => ({ ok: true, value: { deleted: true, id } })
        };
      }
    ],
    [
      'update-status',
      async ({ id, status }, options) =>
        update(id, '--status', await settableStatus(status, options))
    ],
    [
      'update-priority',
      ({ id, priority }) => update(id, '--priority', priorityLevel(priority))
    ],
    [
      'update-type',
      ({ id, type }) => update(id, '--type', oneOf(type, ISSUE_TYPES, 'type'))
    ],
    [
      'update-assignee',
      ({ id, assignee }) => update(id, '--assignee', text(assignee, 'assignee'))
    ],
    ['update-due', ({ id, due }) => update(id, '--due', dueValue(due))],
    [
      'edit-text',
      ({ id, field, value }) => {
        const name = oneOf(field, Object.keys(TEXT_FIELDS), 'field');
        return TEXT_FIELDS[name](issueId(id), text(value, 'value'));
      }
    ],
    ['label-add', (payload) => changeLabel('add', payload)],
    ['label-remove', (payload) => changeLabel('remove', payload)],
    ['dep-add', (payload) => changeDependency('add', payload)],
    ['dep-remove', (payload) => changeDependency('remove', payload)],
    ['add-comment', addComment],
    ['jira-pull', jiraPull],
    ['jira-push', jiraPush]
  ])
);

/** @type {Record<string, (id: IssueId, value: string) => Write | Promise<Write>>} */
const TEXT_FIELDS = {
  title: (id, value) => update(id, '--title', value),
  acceptance: (id, value) => update(id, '--acceptance-criteria', value),
  description: (id, value) =>
    updateFromInput(id, '--description', '--body-file', value),
  design: (id, value) =>
    updateFromInput(id, '--design', '--design-file', value),
  notes: updateNotes
};

/**
 * Check a message, run its `bd` call and have the lists of the workspace
 * refreshed.
 *
 * @param {WriteValidator} validate
 * @param {Record<string, unknown>} payload
 * @param {Workspace} workspace
 * @returns {Promise<HandlerResult>}
 */
export async function runWrite(validate, payload, workspace) {
  const options = { cwd: workspace.root_dir };
  const write = await validate(payload, options);
  const { args, input, timeout_ms, id, reply } = write;
  const output = await runBd(args, { ...options, input, timeout_ms });
  if (output.code !== 0) {
    return bdFailure(output.stderr);
  }
  workspace.requestRefresh(EDIT_REFRESH_MS);
  return reply ? reply(output, workspace) : workspace.showIssue(issueId(id));
}

/**
 * @param {unknown} id
 * @param {string} flag
 * @param {string} value
 * @returns {Write}
 */
function update(id, flag, value) {
  const issue_id = issueId(id);
  return { id: issue_id, args: ['update', issue_id, flag, value] };
}

/**
 * Set a text that `bd` can read from its input. It would take a `-` for that
 * input anyway, and a command line has no room for a long text.
 *
 * @param {IssueId} id
 * @param {string} flag
 * @param {string} file_flag - Refuses an empty text.
 * @param {string} value
 * @returns {Write}
 */
function updateFromInput(id, flag, file_flag, value) {
  return value.trim() === ''
    ? update(id, flag, value)
    : { ...update(id, file_flag, '-'), input: value };
}

/**
 * Since 1.4.0, `bd` overwrites notes only when told twice.
 *
 * @param {IssueId} id
 * @param {string} value
 * @returns {Promise<Write>}
 */
async function updateNotes(id, value) {
  if (!(await bdKnowsFlag('update', '--clear-notes'))) {
    return update(id, '--notes', value);
  }
  return {
    id,
    args:
      value.trim() === ''
        ? ['update', id, '--clear-notes']
        : ['update', id, '--notes', value, '--force']
  };
}

/**
 * @param {'add' | 'remove'} action
 * @param {Record<string, unknown>} payload
 * @returns {Write}
 */
function changeLabel(action, payload) {
  const id = issueId(payload.id);
  const label = nonEmptyText(payload.label, 'label');
  return { id, args: ['label', action, id, '--', label] };
}

/**
 * @param {'add' | 'remove'} action
 * @param {Record<string, unknown>} payload - Issue `a` depends on `b`. The
 * answer is `view_id`, or `a` without it.
 * @returns {Write}
 */
function changeDependency(action, { a, b, view_id }) {
  const from = issueId(a, 'a');
  return {
    id: view_id ? issueId(view_id, 'view_id') : from,
    args: ['dep', action, from, issueId(b, 'b')]
  };
}

/**
 * @param {Record<string, unknown>} payload
 * @param {{ cwd: string }} options
 * @returns {Promise<Write>}
 */
async function addComment(payload, options) {
  const id = issueId(payload.id);
  const comment = nonEmptyText(payload.text, 'text');
  const author = await getGitUserName(options);
  return {
    args: [
      ...(author ? ['--actor', author] : []),
      ...['comments', 'add', id, '--', comment]
    ],
    reply: (_output, workspace) => workspace.getComments(id)
  };
}

/**
 * @param {Record<string, unknown>} payload
 * @returns {Write}
 */
function createIssue(payload) {
  const { type, priority, labels = [], parent, due } = payload;
  const args = [
    'create',
    '--json',
    `--title=${nonEmptyText(payload.title, 'title')}`
  ];
  if (type !== undefined) {
    args.push(`--type=${oneOf(type, ISSUE_TYPES, 'type')}`);
  }
  if (priority !== undefined) {
    args.push(`--priority=${priorityLevel(priority)}`);
  }
  if (!Array.isArray(labels)) {
    throw new BadRequest('labels must be a list');
  }
  if (labels.length > 0) {
    // bd reads the list as a line of CSV.
    const fields = labels.map(
      (label) => `"${nonEmptyText(label, 'label').replaceAll('"', '""')}"`
    );
    args.push(`--labels=${fields.join(',')}`);
  }
  const assignee = text(payload.assignee ?? '', 'assignee');
  if (assignee) {
    args.push(`--assignee=${assignee}`);
  }
  if (parent) {
    args.push(`--parent=${issueId(parent, 'parent')}`);
  }
  if (due) {
    args.push(`--due=${dueValue(due)}`);
  }
  const description = text(payload.description ?? '', 'description');
  const has_description = description.trim() !== '';
  if (has_description) {
    args.push('--body-file=-');
  }
  return {
    args,
    input: has_description ? description : undefined,
    reply: ({ stdout }) => ({
      ok: true,
      value: { created: true, id: createdId(stdout) }
    })
  };
}

/**
 * @param {string} stdout - What `bd create --json` printed.
 */
function createdId(stdout) {
  try {
    return String(JSON.parse(stdout).id ?? '');
  } catch {
    // The issue exists all the same.
    return '';
  }
}

/**
 * People set neither `pinned` nor `hooked`, which `bd` keeps for itself. They
 * may set the custom statuses of the workspace.
 *
 * @param {unknown} status
 * @param {{ cwd: string }} options
 */
async function settableStatus(status, options) {
  /** @type {string[]} */
  const settable = [...SETTABLE_STATUSES];
  if (typeof status === 'string' && !settable.includes(status)) {
    const custom = await getCustomStatuses(options);
    settable.push(...custom.map(({ name }) => name));
  }
  return oneOf(status, settable, 'status');
}

/** @param {unknown} priority */
function priorityLevel(priority) {
  if (
    !Number.isInteger(priority) ||
    Number(priority) < 0 ||
    Number(priority) > 4
  ) {
    throw new BadRequest('priority must be a number from 0 to 4');
  }
  return String(priority);
}
