/**
 * The folder name of a workspace, from a Unix or a Windows path.
 *
 * @param {string} workspace_path
 */
export function workspaceName(workspace_path) {
  return workspace_path.split(/[\\/]/).filter(Boolean).at(-1) || 'Unknown';
}

/**
 * Names for a list of workspaces. Two folders of the same name are told apart
 * by the folder above them.
 *
 * @param {string[]} paths
 * @returns {Map<string, string>} The name of each path.
 */
export function workspaceNames(paths) {
  const names = paths.map(workspaceName);
  return new Map(
    paths.map((path, i) => {
      const is_shared = names.filter((name) => name === names[i]).length > 1;
      const parts = path.split(/[\\/]/).filter(Boolean);
      return [
        path,
        is_shared && parts.length > 1 ? `${parts.at(-2)}/${names[i]}` : names[i]
      ];
    })
  );
}
