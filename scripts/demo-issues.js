/**
 * Made-up issues of "Kettle", an imaginary recipe app that works offline.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * @typedef {{
 *   id: string,
 *   title: string,
 *   type?: string,
 *   status?: string,
 *   priority?: number,
 *   assignee?: string,
 *   labels?: string[],
 *   parent?: string,
 *   blocked_by?: string[],
 *   age: number,
 *   updated?: number,
 *   closed?: number,
 *   due?: number,
 *   description?: string,
 *   design?: string,
 *   notes?: string,
 *   acceptance?: string,
 *   comments?: Array<[string, number, string]>
 * }} DemoIssue
 */

/** @type {DemoIssue[]} */
const ISSUES = [
  {
    id: 'sync',
    title: 'Recipes sync between phone and laptop without an account',
    type: 'epic',
    status: 'in_progress',
    priority: 1,
    assignee: 'mira',
    labels: ['sync'],
    age: 21 * DAY,
    updated: 2 * HOUR,
    due: -9 * DAY,
    description:
      'People cook from a phone and plan on a laptop. Both must show the same recipes, also after a week offline.\n\nNo account and no server of ours: devices pair with a code and talk over the local network.'
  },
  {
    id: 'sync.1',
    title: 'Pair two devices with a six-digit code',
    type: 'feature',
    status: 'closed',
    priority: 1,
    assignee: 'mira',
    labels: ['sync', 'mobile'],
    parent: 'sync',
    age: 20 * DAY,
    closed: 6 * DAY
  },
  {
    id: 'sync.2',
    title: 'Merge edits made offline on both devices',
    type: 'feature',
    status: 'in_progress',
    priority: 0,
    assignee: 'agent-fern',
    labels: ['sync'],
    parent: 'sync',
    age: 18 * DAY,
    updated: 12 * MINUTE,
    due: -2 * DAY,
    description:
      'When both devices changed the same recipe, keep both changes. Losing a step of a recipe is worse than showing one twice.\n\n- Ingredients merge line by line\n- Steps merge by position\n- The title of the last edit wins',
    design:
      'Every edit is an operation with a device id and a counter:\n\n```js\n{ device: "phone-7f", n: 41, op: "set", path: "steps/3", value: "Rest 10 min" }\n```\n\nOperations are sorted by `n`, then by device, so both sides end with the same recipe.',
    acceptance:
      '- [x] Same recipe on both devices after a merge, in any order\n- [x] 1,000 offline edits merge in under a second\n- [ ] A deleted recipe stays deleted',
    notes: 'The property test found one bug: two inserts at step 0 swapped.',
    comments: [
      [
        'mira',
        26 * HOUR,
        'Please keep both versions of a step if they differ. We can let people pick later.'
      ],
      [
        'agent-fern',
        3 * HOUR,
        'Done for steps and ingredients. Two tests are left:\n\n1. delete against edit\n2. a clock that runs backwards'
      ]
    ]
  },
  {
    id: 'sync.3',
    title: 'Show when a device was last in sync',
    type: 'task',
    status: 'open',
    priority: 2,
    labels: ['sync', 'design'],
    parent: 'sync',
    blocked_by: ['sync.2'],
    age: 16 * DAY
  },
  {
    id: 'sync.4',
    title: 'Send photos after the text, so recipes open fast',
    type: 'feature',
    status: 'open',
    priority: 2,
    assignee: 'jonas',
    labels: ['sync', 'performance'],
    parent: 'sync',
    blocked_by: ['sync.2'],
    age: 15 * DAY
  },
  {
    id: 'sync.5',
    title: 'Try it with a laptop that slept for a week',
    type: 'task',
    status: 'in_review',
    priority: 1,
    assignee: 'jonas',
    labels: ['sync'],
    parent: 'sync',
    age: 9 * DAY,
    updated: 5 * HOUR
  },
  {
    id: 'cook',
    title: 'Cooking mode that you can read from the stove',
    type: 'epic',
    status: 'open',
    priority: 1,
    assignee: 'jonas',
    labels: ['mobile', 'design'],
    age: 30 * DAY,
    updated: 1 * DAY,
    due: -20 * DAY
  },
  {
    id: 'cook.1',
    title: 'Keep the screen on while cooking',
    type: 'task',
    status: 'closed',
    priority: 1,
    assignee: 'agent-moss',
    labels: ['mobile'],
    parent: 'cook',
    age: 28 * DAY,
    closed: 3 * HOUR
  },
  {
    id: 'cook.2',
    title: 'Big text, one step at a time',
    type: 'feature',
    status: 'closed',
    priority: 1,
    assignee: 'jonas',
    labels: ['mobile', 'design'],
    parent: 'cook',
    age: 27 * DAY,
    closed: 8 * HOUR
  },
  {
    id: 'cook.3',
    title: 'Start a timer by tapping a time in the text',
    type: 'feature',
    status: 'in_progress',
    priority: 2,
    assignee: 'agent-moss',
    labels: ['mobile'],
    parent: 'cook',
    age: 12 * DAY,
    updated: 35 * MINUTE
  },
  {
    id: 'cook.4',
    title: 'Next step by voice, for hands full of dough',
    type: 'spike',
    status: 'open',
    priority: 3,
    labels: ['mobile'],
    parent: 'cook',
    age: 11 * DAY
  },
  {
    id: 'cook.5',
    title: 'Timers keep running when the app is closed',
    type: 'bug',
    status: 'open',
    priority: 0,
    assignee: 'mira',
    labels: ['mobile'],
    parent: 'cook',
    age: 2 * DAY,
    due: 1 * DAY,
    description:
      'On Android the timer stops about a minute after the app goes to the background. The egg does not.'
  },
  {
    id: 'import',
    title: 'Bring recipes in from anywhere',
    type: 'epic',
    status: 'open',
    priority: 2,
    labels: ['import'],
    age: 25 * DAY,
    updated: 3 * DAY
  },
  {
    id: 'import.1',
    title: 'Read a recipe from a web page',
    type: 'feature',
    status: 'closed',
    priority: 2,
    assignee: 'agent-fern',
    labels: ['import'],
    parent: 'import',
    age: 24 * DAY,
    closed: 2 * DAY
  },
  {
    id: 'import.2',
    title: 'Read a recipe from a photo of a cookbook page',
    type: 'feature',
    status: 'open',
    priority: 2,
    labels: ['import'],
    parent: 'import',
    age: 22 * DAY
  },
  {
    id: 'import.3',
    title: 'Fractions such as ½ and 1 1/2 are read as 1',
    type: 'bug',
    status: 'in_review',
    priority: 1,
    assignee: 'agent-fern',
    labels: ['import'],
    parent: 'import',
    age: 4 * DAY,
    updated: 50 * MINUTE
  },
  {
    id: 'import.4',
    title: 'Export everything to plain text files',
    type: 'feature',
    status: 'open',
    priority: 3,
    labels: ['import'],
    parent: 'import',
    age: 19 * DAY
  },
  {
    id: 'v1',
    title: 'Kettle 1.0 in both app stores',
    type: 'milestone',
    status: 'open',
    priority: 1,
    labels: ['release'],
    blocked_by: ['sync', 'cook'],
    age: 30 * DAY,
    due: -28 * DAY
  },
  {
    id: 'a3f',
    title: 'Search finds "aubergine" when the recipe says "eggplant"',
    type: 'story',
    status: 'open',
    priority: 2,
    labels: ['search'],
    age: 8 * DAY
  },
  {
    id: 'b71',
    title: 'Scrolling the recipe list drops frames with 500 photos',
    type: 'bug',
    status: 'in_progress',
    priority: 1,
    assignee: 'jonas',
    labels: ['performance'],
    age: 5 * DAY,
    updated: 4 * HOUR
  },
  {
    id: 'c09',
    title: 'Store recipes as one SQLite file or as text files?',
    type: 'decision',
    status: 'closed',
    priority: 1,
    assignee: 'mira',
    labels: ['sync'],
    age: 29 * DAY,
    closed: 1 * HOUR,
    description: 'SQLite. One file is easier to back up and search.'
  },
  {
    id: 'd52',
    title: 'Update the build to Node 24',
    type: 'chore',
    status: 'closed',
    priority: 3,
    assignee: 'agent-moss',
    labels: ['tooling'],
    age: 7 * DAY,
    closed: 5 * HOUR
  },
  {
    id: 'e18',
    title: 'Convert cups to grams for the ingredient, not by volume',
    type: 'feature',
    status: 'open',
    priority: 2,
    assignee: 'mira',
    labels: ['import'],
    age: 6 * DAY
  },
  {
    id: 'f44',
    title: 'Dark mode shows white photo borders',
    type: 'bug',
    status: 'open',
    priority: 3,
    labels: ['design'],
    age: 3 * DAY
  },
  {
    id: 'g60',
    title: 'Shopping list grouped by shop section',
    type: 'feature',
    status: 'open',
    priority: 2,
    labels: ['design'],
    age: 14 * DAY
  },
  {
    id: 'h27',
    title: 'Meal plan for a week',
    type: 'story',
    status: 'deferred',
    priority: 4,
    labels: ['design'],
    age: 26 * DAY
  },
  {
    id: 'j83',
    title: 'Ask three home cooks to test cooking mode',
    type: 'task',
    status: 'blocked',
    priority: 2,
    assignee: 'mira',
    labels: ['design'],
    blocked_by: ['cook.3'],
    age: 10 * DAY
  },
  {
    id: 'k15',
    title: 'Privacy page: we store nothing',
    type: 'task',
    status: 'open',
    priority: 2,
    labels: ['release'],
    blocked_by: ['c09'],
    age: 9 * DAY
  },
  {
    id: 'm90',
    title: 'App icon is blurry on Windows',
    type: 'bug',
    status: 'closed',
    priority: 3,
    assignee: 'agent-moss',
    labels: ['design'],
    age: 13 * DAY,
    closed: 30 * HOUR
  }
];

/**
 * The demo issues as rows for `bd import`, dated relative to `now`.
 *
 * @param {number} now
 */
export function demoIssues(now) {
  /**
   * @param {number} ago
   */
  const at = (ago) => new Date(now - ago).toISOString();
  /**
   * @param {string} id
   */
  const full = (id) => `kettle-${id}`;
  return ISSUES.map((it) => ({
    id: full(it.id),
    title: it.title,
    issue_type: it.type || 'task',
    status: it.status || 'open',
    priority: it.priority ?? 2,
    description: it.description || '',
    design: it.design || '',
    notes: it.notes || '',
    acceptance_criteria: it.acceptance || '',
    ...(it.assignee ? { assignee: it.assignee } : {}),
    ...(it.due !== undefined ? { due_at: at(it.due) } : {}),
    ...(it.closed !== undefined
      ? { closed_at: at(it.closed), close_reason: 'Done' }
      : {}),
    created_at: at(it.age),
    updated_at: at(it.updated ?? it.closed ?? it.age),
    labels: it.labels || [],
    dependencies: [
      ...(it.parent ? [[it.parent, 'parent-child']] : []),
      ...(it.blocked_by || []).map((id) => [id, 'blocks'])
    ].map(([id, type]) => ({
      issue_id: full(it.id),
      depends_on_id: full(id),
      type,
      created_at: at(it.age)
    })),
    comments: (it.comments || []).map(([author, ago, text], index) => ({
      id: `${full(it.id)}-c${index + 1}`,
      issue_id: full(it.id),
      author,
      text,
      created_at: at(ago)
    }))
  }));
}
