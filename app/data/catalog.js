/** Client id of the subscription that holds every open issue. */
export const CATALOG_ID = 'catalog';

/**
 * @typedef {{ id: string, title?: string, status?: string, issue_type?: string, assignee?: string, labels?: string[], parent?: string }} CatalogIssue
 */

/**
 * What the views need to know about issues outside their own list: names for
 * the filters, and the title and parent of any open issue.
 *
 * @typedef {{ issues: readonly CatalogIssue[], epics: CatalogIssue[], assignees: string[], labels: string[], get: (id: string) => CatalogIssue | undefined, childrenOf: (id: string) => CatalogIssue[] }} Catalog
 */

/** @type {Catalog} */
const EMPTY = {
  issues: [],
  epics: [],
  assignees: [],
  labels: [],
  get: () => undefined,
  childrenOf: () => []
};

/** @type {WeakMap<readonly CatalogIssue[], Catalog>} */
const built = new WeakMap();

/**
 * @param {Iterable<string | undefined>} names
 */
function sortedNames(names) {
  const unique = new Set(
    [...names].map((name) => (name || '').trim()).filter(Boolean)
  );
  return [...unique].sort((a, b) => a.localeCompare(b));
}

/**
 * @param {{ getStore?: (client_id: string) => { snapshot: () => readonly any[] } | null } | undefined} issue_stores
 * @returns {Catalog}
 */
export function readCatalog(issue_stores) {
  const issues = issue_stores?.getStore?.(CATALOG_ID)?.snapshot();
  if (!issues) {
    return EMPTY;
  }
  let catalog = built.get(issues);
  if (!catalog) {
    const by_id = new Map(issues.map((it) => [it.id, it]));
    /** @type {Map<string, CatalogIssue[]>} */
    const by_parent = new Map();
    for (const it of issues) {
      if (it.parent) {
        by_parent.set(it.parent, [...(by_parent.get(it.parent) || []), it]);
      }
    }
    catalog = {
      issues,
      epics: issues.filter((it) => it.issue_type === 'epic'),
      assignees: sortedNames(issues.map((it) => it.assignee)),
      labels: sortedNames(issues.flatMap((it) => it.labels || [])),
      get: (id) => by_id.get(id),
      childrenOf: (id) => by_parent.get(id) || []
    };
    built.set(issues, catalog);
  }
  return catalog;
}
