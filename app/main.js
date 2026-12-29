/**
 * @import { MessageType } from './protocol.js'
 * @import { WorkspaceInfo } from './state.js'
 */
import { html, render } from 'lit-html';
import { CATALOG_ID, readCatalog } from './data/catalog.js';
import { createLiveLists } from './data/live-lists.js';
import {
  loadPreferences,
  savePreferences,
  saveWorkspace,
  savedWorkspace
} from './data/preferences.js';
import {
  createSubscriptionIssueStores,
  isLoading
} from './data/subscription-issue-stores.js';
import { listsFor } from './data/view-lists.js';
import {
  createHashRouter,
  parseHash,
  parseView,
  parseWorkspace
} from './router.js';
import { createStore } from './state.js';
import { createActivityIndicator } from './utils/activity-indicator.js';
import { errorText } from './utils/errors.js';
import { issueHashFor } from './utils/issue-url.js';
import { debug } from './utils/logging.js';
import { listenForShortcuts } from './utils/shortcuts.js';
import {
  builtInStatusFilters,
  getCustomStatuses,
  setCustomStatuses
} from './utils/status.js';
import { initTheme, toggleTheme } from './utils/theme.js';
import { showToast } from './utils/toast.js';
import { workspaceName } from './utils/workspace-name.js';
import { createBoardView } from './views/board.js';
import { createDetailView } from './views/detail.js';
import { createEpicsView } from './views/epics.js';
import { createFatalErrorDialog } from './views/fatal-error-dialog.js';
import { connectFilterButton, openFilters } from './views/filters.js';
import {
  createFroggorStage,
  makePokable,
  momentFor
} from './views/froggor-stage.js';
import { createIssueDialog } from './views/issue-dialog.js';
import { createListView } from './views/list.js';
import { createTopNav } from './views/nav.js';
import { createNewIssueDialog } from './views/new-issue-dialog.js';
import { createPalette } from './views/palette.js';
import { createShortcutsDialog } from './views/shortcuts-dialog.js';
import { createSuggestions } from './views/suggestions.js';
import { createWorkspacePicker } from './views/workspace-picker.js';
import { createWsClient, isDisconnected } from './ws.js';

/**
 * @param {{ root_dir: string, db_path: string }} workspace - As the server names it.
 */
function toWorkspace({ root_dir, db_path }) {
  return { path: root_dir, database: db_path };
}

/**
 * Compare two workspace paths, ignoring a trailing slash.
 *
 * @param {string} a
 * @param {string} b
 */
function sameWorkspace(a, b) {
  return a.replace(/\/+$/, '') === b.replace(/\/+$/, '');
}

/**
 * Bootstrap the SPA shell with two panels.
 *
 * @param {HTMLElement} root_element - The container element to render into.
 */
export function bootstrap(root_element) {
  const log = debug('main');
  log('bootstrap start');

  // Render route shells (nav is mounted in header)
  const shell = html`
    <h1 class="visually-hidden" id="view-title"></h1>
    <section id="issues-root" class="route issues">
      <aside id="list-panel" class="panel"></aside>
    </section>
    <section id="epics-root" class="route epics" hidden></section>
    <section id="board-root" class="route board" hidden></section>
    <section id="detail-panel" class="route detail" hidden></section>
  `;
  render(shell, root_element);

  /** @type {HTMLElement|null} */
  const nav_mount = document.getElementById('top-nav');
  /** @type {HTMLElement|null} */
  const issues_root = document.getElementById('issues-root');
  /** @type {HTMLElement|null} */
  const epics_root = document.getElementById('epics-root');
  /** @type {HTMLElement|null} */
  const board_root = document.getElementById('board-root');

  /** @type {HTMLElement|null} */
  const list_mount = document.getElementById('list-panel');
  /** @type {HTMLElement|null} */
  const detail_mount = document.getElementById('detail-panel');
  if (list_mount && issues_root && epics_root && board_root && detail_mount) {
    /** @type {HTMLElement|null} */
    const header_loading = document.getElementById('header-loading');
    const activity = createActivityIndicator(header_loading);
    const fatal_dialog = createFatalErrorDialog(root_element);
    const stage = createFroggorStage(document.body);
    const mark = document.querySelector('.app-mark');
    if (mark instanceof HTMLImageElement) {
      makePokable(mark);
    }

    /**
     * Show a blocking dialog when a backend command fails.
     *
     * @param {unknown} err
     * @param {string} context
     */
    function showFatalFromError(err, context) {
      /** @type {string} */
      let message = 'Request failed';
      /** @type {string} */
      let detail = '';

      if (err && typeof err === 'object') {
        const any = /** @type {{ message?: unknown, details?: unknown }} */ (
          err
        );
        if (typeof any.message === 'string' && any.message.length > 0) {
          message = any.message;
        }
        if (typeof any.details === 'string') {
          detail = any.details;
        } else if (any.details && typeof any.details === 'object') {
          try {
            detail = JSON.stringify(any.details, null, 2);
          } catch {
            detail = '';
          }
        }
      } else if (typeof err === 'string' && err.length > 0) {
        message = err;
      }

      const title =
        context && context.length > 0
          ? `Failed to load ${context}`
          : 'Request failed';

      fatal_dialog.open(title, message, detail);
    }

    const client = createWsClient();
    /**
     * True from a lost connection until the new one is in the workspace of
     * this page. An edit sent in between could land in another project.
     */
    let is_away = false;
    /**
     * @param {MessageType} type
     * @param {unknown} [payload]
     */
    const sendInWorkspace = (type, payload) =>
      is_away
        ? Promise.reject({
            code: 'disconnected',
            message: 'Not connected. Try again in a moment.'
          })
        : client.send(type, payload);
    const tracked_send = activity.wrapSend(sendInWorkspace);
    const sub_issue_stores = createSubscriptionIssueStores();
    const lists = createLiveLists({
      send: tracked_send,
      stores: sub_issue_stores
    });
    for (const push_type of /** @type {const} */ ([
      'snapshot',
      'upsert',
      'delete'
    ])) {
      client.on(push_type, (payload) => {
        const push = /** @type {any} */ (payload);
        if (push?.type === push_type && typeof push.id === 'string') {
          sub_issue_stores.applyPush(push);
        }
      });
    }

    // One change can fail every list on the screen: say it once.
    let list_error_at = -Infinity;
    client.on('list-error', (payload) => {
      const p = /** @type {any} */ (payload);
      const list_id = String(p?.id);
      if (list_id.startsWith('detail:')) {
        detail?.showError(list_id.slice('detail:'.length), p.error);
      }
      if (!list_id.startsWith('tab:') || Date.now() - list_error_at < 10_000) {
        return;
      }
      list_error_at = Date.now();
      showToast(
        `This list may be out of date: ${errorText(p.error, 'Beads did not answer')}`,
        'error'
      );
    });

    /**
     * The settings of the workspace. Asked for after the lists: the server
     * runs one bd command at a time.
     */
    function loadSettings() {
      needs_settings = false;
      void loadCustomStatuses();
      void loadLabels();
      void checkJira();
    }

    /**
     * Load the workspace's custom statuses (bd's `status.custom`) from the
     * server, register them and remember them for the next page load, so a
     * persisted filter on a custom status survives the reload.
     */
    async function loadCustomStatuses() {
      try {
        const result = await client.send('get-statuses', {});
        if (result && Array.isArray(result.custom_statuses)) {
          setCustomStatuses(result.custom_statuses);
          store.setState({ custom_statuses: [...getCustomStatuses()] });
        }
      } catch (err) {
        log('failed to load custom statuses: %o', err);
      }
    }

    /** Say so when the installed bd is older than what this app is made for. */
    async function checkBeadsVersion() {
      const notice = document.getElementById('app-notice');
      try {
        const bd = await client.send('get-capabilities', {});
        if (notice && bd?.bd_supported === false) {
          notice.textContent = `Some things may not work: Beads ${bd.bd_version} is installed, and this app needs ${bd.bd_minimum} or newer.`;
          notice.hidden = false;
        }
      } catch (err) {
        log('failed to read the bd version: %o', err);
      }
    }

    let has_jira = false;

    /** The Jira actions only show in a workspace that is set up for Jira. */
    async function checkJira() {
      try {
        const jira = await client.send('jira-status', {});
        has_jira = jira?.configured === true;
      } catch (err) {
        has_jira = false;
        log('failed to read the Jira status: %o', err);
      }
      detail?.setJira(has_jira);
    }

    async function pullFromJira() {
      showToast('Getting issues from Jira…');
      try {
        await tracked_send('jira-pull', {});
        showToast('Issues from Jira are up to date', 'success');
      } catch (err) {
        showToast(errorText(err, 'Jira did not answer'), 'error');
      }
    }

    /** Load the labels the filter offers. */
    async function loadLabels() {
      try {
        const result = await client.send('list-labels', {});
        if (Array.isArray(result)) {
          store.setState({ labels: result.map(String) });
        }
      } catch (err) {
        log('failed to load labels: %o', err);
      }
    }

    // While a workspace from the link or the last visit may still be picked,
    // nothing is loaded: it would come from the wrong project.
    let is_choosing_workspace = false;
    let workspace_load = 0;
    let needs_settings = true;

    /**
     * Remember the workspace this page is in now. Labels, people, epics and
     * custom statuses belong to one workspace, so a change drops their filters.
     *
     * @param {string} path
     * @param {WorkspaceInfo} current - The same workspace, as the server has it.
     */
    function rememberWorkspace(path, current) {
      const { filters, workspace } = store.getState();
      const before = savedWorkspace() ?? workspace.current?.path;
      saveWorkspace(path);
      store.setState({
        workspace: { current },
        filters:
          before === path
            ? {}
            : {
                label: '',
                assignee: '',
                epic: '',
                status: builtInStatusFilters(filters.status)
              }
      });
    }

    /**
     * Move this page to another workspace. The server drops the lists of this
     * connection, so they are asked for again.
     *
     * @param {string} path
     */
    async function enterWorkspace(path) {
      const result = await client.send('set-workspace', { path });
      if (!result?.workspace) {
        return;
      }
      if (result.changed) {
        needs_settings = true;
        epics_view.leave();
        closeDetail();
        lists.restart();
      }
      rememberWorkspace(path, toWorkspace(result.workspace));
      showWorkspace();
    }

    /** Load what the page shows, unless the workspace is still being picked. */
    function showWorkspace() {
      if (is_choosing_workspace) {
        return;
      }
      openSelectedDetail();
      const state = store.getState();
      const wanted = listsFor(state);
      lists.sync(
        'view',
        Object.fromEntries(
          Object.entries(wanted).map(([id, { spec }]) => [id, spec])
        ),
        (err, id) => {
          sub_issue_stores.markFailed(id);
          showFatalFromError(err, wanted[id].title);
        }
      );
      if (state.view === 'epics') {
        epics_view.load();
      } else {
        epics_view.leave();
      }
      if (needs_settings) {
        loadSettings();
      }
    }

    /**
     * Learn which workspaces there are, and enter the one the link names or
     * the one of the last visit.
     */
    async function loadWorkspaces() {
      const load = ++workspace_load;
      const linked = parseWorkspace(window.location.hash || '');
      const saved = savedWorkspace();
      is_choosing_workspace = linked !== null || saved !== null;
      try {
        const result = await client.send('list-workspaces', {});
        if (load !== workspace_load) {
          return;
        }
        if (Array.isArray(result?.workspaces)) {
          /** @type {WorkspaceInfo[]} */
          const available = result.workspaces;
          const current = result.current ? toWorkspace(result.current) : null;
          store.setState({ workspace: { current, available } });
          // A link can come from anyone: only enter a workspace the server
          // knows.
          const linked_path =
            linked === null
              ? undefined
              : available.find(({ path }) => sameWorkspace(path, linked))?.path;
          const target =
            linked_path ?? available.find(({ path }) => path === saved)?.path;
          if (target && target !== current?.path) {
            await enterWorkspace(target);
          } else if (current && (linked_path || saved)) {
            rememberWorkspace(current.path, current);
          }
          if (linked_path) {
            forgetLinkedWorkspace(linked);
          }
        }
      } catch (err) {
        log('failed to load workspaces: %o', err);
        if (isDisconnected(err)) {
          return;
        }
        showToast(errorText(err, 'The project could not be opened'), 'error');
      }
      if (load === workspace_load) {
        is_choosing_workspace = false;
        showWorkspace();
      }
    }

    /**
     * Take an applied workspace out of the address, so a reload follows the
     * picker instead of switching back to the link.
     *
     * @param {string | null} linked
     */
    function forgetLinkedWorkspace(linked) {
      const hash = window.location.hash || '';
      if (parseWorkspace(hash) === linked) {
        const id = parseHash(hash);
        const view = parseView(hash);
        window.history.replaceState(
          window.history.state,
          '',
          id ? issueHashFor(view, id) : `#/${view}`
        );
      }
    }

    let is_connected = true;
    client.onConnection?.((/** @type {string} */ connection) => {
      log('ws state %s', connection);
      is_connected = connection === 'open';
      if (is_connected && is_away) {
        void resumeConnection();
      } else if (
        (connection === 'closed' || connection === 'reconnecting') &&
        !is_away
      ) {
        is_away = true;
        stage.setOffline(true);
      }
    });

    /**
     * A new connection starts in the start folder of the server and follows no
     * list.
     */
    async function resumeConnection() {
      const { current } = store.getState().workspace;
      let is_same = true;
      try {
        if (current) {
          await client.send('set-workspace', { path: current.path });
        }
      } catch (err) {
        if (isDisconnected(err)) {
          return;
        }
        // The project is gone from the server: show the one it does have.
        is_same = false;
        showToast(errorText(err, 'The project could not be opened'), 'error');
        closeDetail();
        await loadWorkspaces();
        if (!is_connected) {
          return;
        }
      }
      is_away = false;
      stage.setOffline(false);
      if (is_same) {
        lists.resume();
        showToast('Reconnected', 'success', 2200);
      } else {
        lists.restart();
      }
      if (current) {
        loadSettings();
      } else {
        void loadWorkspaces();
      }
    }

    const store = createStore(loadPreferences());
    savePreferences(store);
    // A link can also arrive in a loaded tab: pasted into the address bar,
    // reached with back or forward, or clicked inside the board. This listener
    // is added before the router starts, so the issue waits for its workspace.
    window.addEventListener('hashchange', () => {
      if (parseWorkspace(window.location.hash || '') !== null) {
        void loadWorkspaces();
      }
    });
    const router = createHashRouter(store);
    router.start();
    /**
     * @param {string} type
     * @param {unknown} payload
     */
    const transport = async (type, payload) => {
      const open_before = isLoading(sub_issue_stores, CATALOG_ID)
        ? null
        : readCatalog(sub_issue_stores);
      const result = await tracked_send(
        /** @type {MessageType} */ (type),
        payload
      );
      if (type === 'update-status' && open_before) {
        const { id, status } = /** @type {{ id: string, status: string }} */ (
          payload
        );
        const moment = momentFor(id, status, open_before);
        if (moment) {
          stage.play(moment);
        }
      }
      return result;
    };
    // Top navigation (optional mount)
    if (nav_mount) {
      createTopNav(nav_mount, store, router);
    }

    const filter_button = document.getElementById('filter-btn');
    if (filter_button) {
      connectFilterButton(filter_button, store);
    }

    // Workspace picker (mount now that store exists)
    const workspace_mount = document.getElementById('workspace-picker');
    if (workspace_mount) {
      createWorkspacePicker(workspace_mount, store, async (path) => {
        try {
          await enterWorkspace(path);
          showToast('Switched to ' + workspaceName(path), 'success', 2000);
        } catch (err) {
          showToast(errorText(err, 'The project could not be opened'), 'error');
          throw err;
        }
      });
    }

    // Global New Issue dialog (UI-106) mounted at root so it is always visible
    const new_issue_dialog = createNewIssueDialog(
      root_element,
      (type, payload) => tracked_send(type, payload),
      router,
      sub_issue_stores
    );
    // Header button
    try {
      const btn_new = /** @type {HTMLButtonElement|null} */ (
        document.getElementById('new-issue-btn')
      );
      if (btn_new) {
        btn_new.addEventListener('click', () => new_issue_dialog.open());
      }
    } catch {
      // ignore missing header
    }

    const issues_view = createListView(
      list_mount,
      transport,
      (hash) => {
        const id = parseHash(hash);
        if (id) {
          router.gotoIssue(id);
        }
      },
      store,
      sub_issue_stores
    );
    void issues_view.load();

    /**
     * The issue before or after another one, in the order the view behind the
     * panel shows them.
     *
     * @param {string | null} id
     * @param {1 | -1} step
     */
    function neighbourOf(id, step) {
      const root = document.getElementById(`${store.getState().view}-root`);
      // The board shows an issue twice when it is in progress and blocked.
      const ids = [
        ...new Set(
          Array.from(
            root?.querySelectorAll('[data-issue-id]') || [],
            (el) => el.getAttribute('data-issue-id') || ''
          )
        )
      ];
      const index = ids.indexOf(id || '');
      return index === -1 ? null : ids[index + step] || null;
    }

    const dialog = createIssueDialog(detail_mount, {
      onClose: () => router.closeIssue(store.getState().view),
      canStep: (step) =>
        neighbourOf(store.getState().selected_id, step) !== null,
      onStep(step) {
        const id = neighbourOf(store.getState().selected_id, step);
        if (id) {
          router.gotoIssue(id, { is_step: true });
        }
      },
      linkFor(id) {
        const { view, workspace } = store.getState();
        const link = new URL(window.location.href);
        link.hash =
          issueHashFor(view, id) +
          (workspace.current
            ? `&workspace=${encodeURIComponent(workspace.current.path)}`
            : '');
        return link.href;
      }
    });

    /**
     * Load comments outside the global activity indicator so a slow comments
     * request does not keep the entire application in a loading state.
     *
     * @param {string} type
     * @param {unknown} payload
     */
    const detail_transport = async (type, payload) => {
      if (type === 'get-comments') {
        return sendInWorkspace(/** @type {MessageType} */ (type), payload);
      }
      return transport(type, payload);
    };

    /** @type {ReturnType<typeof createDetailView> | null} */
    let detail = null;
    // Mount details into the dialog body only
    detail = createDetailView(
      dialog.getMount(),
      detail_transport,
      (hash) => {
        const id = parseHash(hash);
        if (id) {
          router.gotoIssue(id);
        } else {
          router.closeIssue(parseView(hash));
        }
      },
      sub_issue_stores,
      () => store.getState().workspace.current?.path || ''
    );

    const detail_panel = detail_mount;
    /** The issue the panel follows. @type {string | null} */
    let active_detail_id = null;

    /** Open the panel for the selected issue, or close it when there is none. */
    function openSelectedDetail() {
      const id = store.getState().selected_id;
      if (!id) {
        dialog.close();
        detail_panel.hidden = true;
        closeDetail();
      } else if (id !== active_detail_id && !is_choosing_workspace) {
        active_detail_id = id;
        detail_panel.hidden = false;
        dialog.open(id);
        void detail?.load(id);
        lists.sync(
          'detail',
          { [`detail:${id}`]: { type: 'issue-detail', params: { id } } },
          (err) => detail?.showError(id, err)
        );
      }
    }

    function closeDetail() {
      active_detail_id = null;
      detail?.clear();
      lists.sync('detail', {});
    }

    const epics_view = createEpicsView(
      epics_root,
      transport,
      (id) => router.gotoIssue(id),
      lists,
      sub_issue_stores,
      store
    );
    const board_view = createBoardView(
      board_root,
      transport,
      (id) => router.gotoIssue(id),
      store,
      sub_issue_stores
    );
    /**
     * Show the selected view and load its lists.
     *
     * @param {{ selected_id: string | null, view: 'issues'|'epics'|'board', filters: any }} s
     */
    const onRouteChange = (s) => {
      if (issues_root && epics_root && board_root && detail_mount) {
        issues_root.hidden = s.view !== 'issues';
        epics_root.hidden = s.view !== 'epics';
        board_root.hidden = s.view !== 'board';
      }
      const view_title = document.getElementById('view-title');
      if (view_title) {
        view_title.textContent = {
          issues: 'Issues',
          epics: 'Epics',
          board: 'Board'
        }[s.view];
      }
      // The rest goes on in the background of an open issue.
      showWorkspace();
      if (!s.selected_id && s.view === 'board') {
        void board_view.load();
      }
    };
    store.subscribe(onRouteChange);
    void loadWorkspaces();
    onRouteChange(store.getState());
    void checkBeadsVersion();

    createSuggestions(
      document.body.appendChild(document.createElement('div')),
      sub_issue_stores
    );
    // After the views, so that the list behind the panel is up to date.
    sub_issue_stores.subscribe(() => dialog.refresh());
    const shortcuts_dialog = createShortcutsDialog(root_element);
    const palette = createPalette(root_element, {
      issue_stores: sub_issue_stores,
      lists,
      gotoIssue: (id) => router.gotoIssue(id),
      getCommands: () => [
        {
          title: 'New issue',
          hint: 'C',
          run: () => new_issue_dialog.open()
        },
        {
          title: 'Go to Issues',
          hint: '1',
          run: () => router.gotoView('issues')
        },
        {
          title: 'Go to Board',
          hint: '2',
          run: () => router.gotoView('board')
        },
        {
          title: 'Go to Epics',
          hint: '3',
          run: () => router.gotoView('epics')
        },
        ...(has_jira
          ? [
              {
                title: 'Get issues from Jira',
                run: () => void pullFromJira()
              }
            ]
          : []),
        {
          title: 'Switch between light and dark',
          hint: 'T',
          run: toggleTheme
        },
        {
          title: 'Keyboard shortcuts',
          hint: '?',
          run: () => shortcuts_dialog.open()
        }
      ]
    });
    document
      .getElementById('search-btn')
      ?.addEventListener('click', () => palette.open());

    // Its address is a place on the page, which the router would take for a view.
    document.querySelector('.skip-link')?.addEventListener('click', (ev) => {
      ev.preventDefault();
      root_element.focus();
    });

    /** From there the view itself moves the focus. */
    function focusFirstIssue() {
      /** @type {HTMLElement | null} */
      const first = document.querySelector(
        '.route:not([hidden]) :is(tr, .board-card, .epic-header__title)[data-issue-id]'
      );
      first?.focus();
    }

    listenForShortcuts({
      n: { ctrl: true, run: () => new_issue_dialog.open() },
      k: { ctrl: true, everywhere: true, run: () => palette.open() },
      '/': { run: () => palette.open() },
      c: { run: () => new_issue_dialog.open() },
      1: { run: () => router.gotoView('issues') },
      2: { run: () => router.gotoView('board') },
      3: { run: () => router.gotoView('epics') },
      f: { run: openFilters },
      j: { run: focusFirstIssue },
      t: { run: toggleTheme },
      '?': { run: () => shortcuts_dialog.open() }
    });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    initTheme();
    const app_root = document.getElementById('app');
    if (app_root) {
      bootstrap(app_root);
    }
  });
}
