/**
 * @import { MessageType } from './protocol.js'
 */
import { html, render } from 'lit-html';
import {
  loadPreferences,
  savePreferences,
  saveWorkspace,
  savedWorkspace
} from './data/preferences.js';
import { createDataLayer } from './data/providers.js';
import { createSubscriptionIssueStores } from './data/subscription-issue-stores.js';
import { createSubscriptionStore } from './data/subscriptions-store.js';
import { createTabSubscriptions } from './data/tab-subscriptions.js';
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
import { getCustomStatuses, setCustomStatuses } from './utils/status.js';
import { initTheme, toggleTheme } from './utils/theme.js';
import { showToast } from './utils/toast.js';
import { workspaceName } from './utils/workspace-name.js';
import { createBoardView } from './views/board.js';
import { createDetailView } from './views/detail.js';
import { createEpicsView } from './views/epics.js';
import { createFatalErrorDialog } from './views/fatal-error-dialog.js';
import { createIssueDialog } from './views/issue-dialog.js';
import { createListView } from './views/list.js';
import { createTopNav } from './views/nav.js';
import { createNewIssueDialog } from './views/new-issue-dialog.js';
import { createPalette } from './views/palette.js';
import { createShortcutsDialog } from './views/shortcuts-dialog.js';
import { createSuggestions } from './views/suggestions.js';
import { createWorkspacePicker } from './views/workspace-picker.js';
import { createWsClient } from './ws.js';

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
    const tracked_send = activity.wrapSend((type, payload) =>
      client.send(type, payload)
    );
    // Subscriptions: wire client events and expose subscribe/unsubscribe helpers
    const subscriptions = createSubscriptionStore(tracked_send);
    // Per-subscription stores (source of truth)
    const sub_issue_stores = createSubscriptionIssueStores();
    // Route per-subscription push envelopes to the owning store
    for (const push_type of /** @type {const} */ ([
      'snapshot',
      'upsert',
      'delete'
    ])) {
      client.on(push_type, (payload) => {
        const p = /** @type {any} */ (payload);
        if (p?.type === push_type && typeof p.id === 'string') {
          sub_issue_stores.getStore(p.id)?.applyPush(p);
        }
      });
    }

    // One change can fail every list on the screen: say it once.
    let list_error_at = -Infinity;
    client.on('list-error', (payload) => {
      const p = /** @type {any} */ (payload);
      if (
        !String(p?.id).startsWith('tab:') ||
        Date.now() - list_error_at < 10_000
      ) {
        return;
      }
      list_error_at = Date.now();
      showToast(
        `This list may be out of date: ${errorText(p.error, 'Beads did not answer')}`,
        'error'
      );
    });

    const tab_subscriptions = createTabSubscriptions({
      subscribeList: (client_id, spec) =>
        subscriptions.subscribeList(client_id, spec),
      register: (client_id, spec) => sub_issue_stores.register(client_id, spec),
      unregister: (client_id) => sub_issue_stores.unregister(client_id),
      onError: showFatalFromError
    });
    // Expose activity debug info globally for diagnostics
    // @ts-ignore
    window.__bdui_debug = {
      getPendingSubscriptions: () => tab_subscriptions.pendingKeys(),
      getActivityCount: () => activity.getCount(),
      getActiveRequests: () => activity.getActiveRequests()
    };

    // --- Workspace management ---
    /**
     * Clear all subscriptions and stores, then re-establish them.
     * Called when switching workspaces.
     */
    async function clearAndResubscribe() {
      log('clearing all subscriptions for workspace switch');
      tab_subscriptions.clearStores();
      epics_view.leave();
      // The detail dialog follows the workspace. The store subscriber only
      // subscribes when the selected id changes, so re-subscribe it here,
      // ahead of the lists so the open issue does not wait for them.
      const s = store.getState();
      if (s.selected_id) {
        try {
          sub_issue_stores.unregister(`detail:${s.selected_id}`);
        } catch {
          // ignore
        }
        subscribeDetail(s.selected_id);
      }
      await tab_subscriptions.reset();
      tab_subscriptions.sync(listsFor(store.getState()));
      // The new workspace may configure other custom statuses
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

    /**
     * Handle workspace change request from the picker.
     *
     * @param {string} workspace_path
     */
    async function handleWorkspaceChange(workspace_path) {
      log('requesting workspace switch to %s', workspace_path);
      try {
        const result = await client.send('set-workspace', {
          path: workspace_path
        });
        log('workspace switch result: %o', result);
        if (result && result.workspace) {
          // Update state with new workspace
          store.setState({
            workspace: {
              current: {
                path: result.workspace.root_dir,
                database: result.workspace.db_path
              }
            }
          });
          // Persist preference
          saveWorkspace(workspace_path);
          // Clear and resubscribe if workspace actually changed
          if (result.changed) {
            await clearAndResubscribe();
            showToast(
              'Switched to ' + workspaceName(workspace_path),
              'success',
              2000
            );
          }
        }
      } catch (err) {
        log('workspace switch failed: %o', err);
        showToast('Failed to switch workspace', 'error', 3000);
        throw err;
      }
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

    // Workspace loads in flight. While one runs, a workspace from the link
    // or the saved preference may still be applied, so no detail
    // subscription is created: the issue would be looked up on the wrong
    // project and fail as "not found".
    let workspace_loads = 0;

    /**
     * Load available workspaces from server and update state. Applies the
     * workspace named in the link hash, or else the saved preference, then
     * opens the selected issue.
     */
    async function loadWorkspaces() {
      workspace_loads += 1;
      try {
        const result = await client.send('list-workspaces', {});
        log('workspaces loaded: %o', result);
        if (result && Array.isArray(result.workspaces)) {
          const available = result.workspaces.map((/** @type {any} */ ws) => ({
            path: ws.path,
            database: ws.database,
            pid: ws.pid,
            version: ws.version,
            branch: ws.branch
          }));
          const current = result.current
            ? {
                path: result.current.root_dir,
                database: result.current.db_path
              }
            : null;
          // The workspace this tab subscribed its lists for
          const known = store.getState().workspace.current;
          store.setState({ workspace: { current, available } });

          // A workspace named in the link hash wins over the saved
          // preference, so a deep link opens the issue on its own project.
          const linked = parseWorkspace(window.location.hash || '');
          const linked_ws =
            linked === null
              ? undefined
              : available.find((/** @type {{ path: string }} */ ws) =>
                  sameWorkspace(ws.path, linked)
                );
          const saved = savedWorkspace();
          /** @type {string | null} */
          let target = null;
          if (linked_ws) {
            target = linked_ws.path;
          } else {
            if (linked !== null) {
              log('workspace in link is not registered: %s', linked);
            }
            // Fall back to the saved preference when the link names none
            if (
              saved &&
              available.some(
                (/** @type {{ path: string }} */ ws) => ws.path === saved
              )
            ) {
              target = saved;
            }
          }
          if (target !== null && target !== (current ? current.path : null)) {
            log('switching to workspace from link or preference: %s', target);
            await handleWorkspaceChange(target);
          } else {
            if (linked_ws) {
              // The server is already there, so nothing switches, but the
              // link still decides where a later reload lands.
              saveWorkspace(linked_ws.path);
            }
            // Another client may have moved the server since this tab
            // subscribed. No switch is sent here, so nothing else would
            // replace the lists of the workspace the server has left.
            if (known && current && known.path !== current.path) {
              await clearAndResubscribe();
            }
          }
          // Once applied, the workspace leaves the address bar, so a reload
          // follows the picker instead of switching back to the link.
          const hash = window.location.hash || '';
          if (linked_ws && parseWorkspace(hash) === linked) {
            const id = parseHash(hash);
            const view = parseView(hash);
            window.history.replaceState(
              window.history.state,
              '',
              id ? issueHashFor(view, id) : `#/${view}`
            );
          }
        }
      } catch (err) {
        log('failed to load workspaces: %o', err);
      }
      workspace_loads -= 1;
      if (workspace_loads === 0) {
        openSelectedDetail();
      }
    }

    // Handle workspace-changed events from server (e.g., if another client changes workspace)
    client.on('workspace-changed', (payload) => {
      log('workspace-changed event: %o', payload);
      if (payload && payload.root_dir) {
        store.setState({
          workspace: {
            current: {
              path: payload.root_dir,
              database: payload.db_path
            }
          }
        });
        // Reload workspaces to get fresh list
        void loadWorkspaces();
        // Clear and resubscribe
        void clearAndResubscribe();
      }
    });

    // --- End workspace management (mounting happens after store is created) ---

    // Show toasts for WebSocket connectivity changes
    /** @type {boolean} */
    let had_disconnect = false;
    if (typeof client.onConnection === 'function') {
      /** @type {(s: 'connecting'|'open'|'closed'|'reconnecting') => void} */
      const onConn = (s) => {
        log('ws state %s', s);
        if (s === 'reconnecting' || s === 'closed') {
          had_disconnect = true;
          showToast('Connection lost. Reconnecting…', 'error', 4000);
        } else if (s === 'open' && had_disconnect) {
          had_disconnect = false;
          showToast('Reconnected', 'success', 2200);
        }
      };
      client.onConnection(onConn);
    }
    const store = createStore(loadPreferences());
    savePreferences(store);
    // A link can also arrive in a loaded tab: pasted into the address bar,
    // reached with back or forward, or clicked inside the board. Resolve its
    // workspace as on a fresh load. This listener is added before the router
    // starts, so the load is in flight, and the detail subscription held
    // back, by the time the router selects the linked issue.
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
    const transport = (type, payload) =>
      tracked_send(/** @type {MessageType} */ (type), payload);
    // Top navigation (optional mount)
    if (nav_mount) {
      createTopNav(nav_mount, store, router);
    }

    // Workspace picker (mount now that store exists)
    const workspace_mount = document.getElementById('workspace-picker');
    if (workspace_mount) {
      // Labels, people and epics belong to one workspace: picking another
      // clears those filters. Restoring the saved workspace on load keeps them.
      createWorkspacePicker(workspace_mount, store, async (workspace_path) => {
        await handleWorkspaceChange(workspace_path);
        store.setState({ filters: { label: '', assignee: '', epic: '' } });
      });
    }
    // Load workspaces after WebSocket is connected
    void loadWorkspaces();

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
      const ids = Array.from(
        root?.querySelectorAll('[data-issue-id]') || [],
        (el) => el.getAttribute('data-issue-id') || ''
      );
      const index = ids.indexOf(id || '');
      return index === -1 ? null : ids[index + step] || null;
    }

    /**
     * @param {'issues' | 'epics' | 'board'} view
     */
    function closeIssue(view) {
      // The router keeps a selected issue in the address.
      store.setState({ selected_id: null });
      router.gotoView(view);
    }

    const dialog = createIssueDialog(detail_mount, {
      onClose: () => closeIssue(store.getState().view),
      canStep: (step) =>
        neighbourOf(store.getState().selected_id, step) !== null,
      onStep(step) {
        const id = neighbourOf(store.getState().selected_id, step);
        if (id) {
          router.gotoIssue(id);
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
        return client.send(/** @type {MessageType} */ (type), payload);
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
          closeIssue(parseView(hash));
        }
      },
      sub_issue_stores
    );

    // Open/close dialog based on selected_id (always dialog; no page variant)
    /** @type {null | (() => Promise<void>)} */
    let unsub_detail = null;
    // Id the dialog is subscribed to. The subscriber only subscribes when
    // the id changes; a workspace switch re-subscribes explicitly in
    // clearAndResubscribe.
    /** @type {string | null} */
    let active_detail_id = null;

    /**
     * Open the detail dialog and subscribe it to one issue id.
     *
     * @param {string} id
     */
    function subscribeDetail(id) {
      // Drop the subscription of the issue shown before. A switch that
      // subscribes the same issue again keeps the handle: it unsubscribes by
      // client id, so calling it would cancel the new subscription.
      if (unsub_detail && active_detail_id !== id) {
        void unsub_detail().catch(() => {});
        unsub_detail = null;
      }
      active_detail_id = id;
      if (!detail_mount) {
        return;
      }
      detail_mount.hidden = false;
      dialog.open(id);
      if (detail) {
        void detail.load(id);
      }
      // Wire per-issue subscription for detail
      const client_id = `detail:${id}`;
      const spec = { type: 'issue-detail', params: { id } };
      // Ensure per-subscription issue store exists before subscribing.
      // Register first to avoid dropping the initial snapshot.
      try {
        sub_issue_stores.register(client_id, spec);
      } catch {
        // ignore
      }
      // Subscribe server-side
      void subscriptions
        .subscribeList(client_id, spec)
        .then((unsub) => {
          if (active_detail_id === id) {
            unsub_detail = unsub;
          } else {
            // The selection moved on while this request was in flight
            void unsub().catch(() => {});
          }
        })
        .catch((err) => {
          log('detail subscribe failed: %o', err);
          detail?.showError(id, err);
        });
    }

    /**
     * Open the dialog for the selected issue unless it is already subscribed.
     */
    function openSelectedDetail() {
      const id = store.getState().selected_id;
      if (id && id !== active_detail_id) {
        subscribeDetail(id);
      }
    }

    store.subscribe((s) => {
      if (!s.selected_id) {
        active_detail_id = null;
        try {
          dialog.close();
        } catch {
          // ignore
        }
        if (detail) {
          detail.clear();
        }
        detail_mount.hidden = true;
        if (unsub_detail) {
          void unsub_detail().catch(() => {});
          unsub_detail = null;
        }
        return;
      }
      // While a workspace load is in flight, loadWorkspaces opens the issue
      // once the workspace is settled.
      if (workspace_loads === 0) {
        openSelectedDetail();
      }
    });

    // Removed: issues-changed handling. All views re-render from
    // per-subscription stores which are updated by snapshot/upsert/delete.

    // Toggle route shells on view/detail change and persist
    const data = createDataLayer(transport);
    const epics_view = createEpicsView(
      epics_root,
      data,
      (id) => router.gotoIssue(id),
      subscriptions,
      sub_issue_stores,
      store
    );
    const board_view = createBoardView(
      board_root,
      data,
      (id) => router.gotoIssue(id),
      store,
      sub_issue_stores,
      transport
    );
    /**
     * Manage route visibility and list subscriptions per view.
     *
     * @param {{ selected_id: string | null, view: 'issues'|'epics'|'board', filters: any }} s
     */
    const onRouteChange = (s) => {
      if (issues_root && epics_root && board_root && detail_mount) {
        // Underlying route visibility is controlled only by selected view
        issues_root.hidden = s.view !== 'issues';
        epics_root.hidden = s.view !== 'epics';
        board_root.hidden = s.view !== 'board';
        // detail_mount visibility handled in subscription above
      }
      const view_title = document.getElementById('view-title');
      if (view_title) {
        view_title.textContent = {
          issues: 'Issues',
          epics: 'Epics',
          board: 'Board'
        }[s.view];
      }
      // Ensure subscriptions for the active tab before loading the view to
      // avoid empty initial renders due to racing list-delta.
      tab_subscriptions.sync(listsFor(s));
      if (s.view === 'epics') {
        void epics_view.load();
      } else {
        epics_view.leave();
      }
      if (!s.selected_id && s.view === 'board') {
        void board_view.load();
      }
    };
    store.subscribe(onRouteChange);
    // Ensure initial state is reflected (fixes reload on #/epics)
    onRouteChange(store.getState());
    // After the lists: the server runs one bd command at a time.
    void loadCustomStatuses();
    void loadLabels();
    void checkJira();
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
      subscribeList: (client_id, spec) =>
        subscriptions.subscribeList(client_id, spec),
      gotoIssue: (id) => router.gotoIssue(id),
      getCommands: () => [
        {
          title: 'New issue',
          hint: 'C',
          glyph: 'plus',
          run: () => new_issue_dialog.open()
        },
        {
          title: 'Go to Issues',
          hint: '1',
          glyph: 'list',
          run: () => router.gotoView('issues')
        },
        {
          title: 'Go to Board',
          hint: '2',
          glyph: 'board',
          run: () => router.gotoView('board')
        },
        {
          title: 'Go to Epics',
          hint: '3',
          glyph: 'epics',
          run: () => router.gotoView('epics')
        },
        ...(has_jira
          ? [
              {
                title: 'Get issues from Jira',
                glyph: /** @type {const} */ ('arrow_down'),
                run: () => void pullFromJira()
              }
            ]
          : []),
        {
          title: 'Switch between light and dark',
          hint: 'T',
          glyph: 'moon',
          run: toggleTheme
        },
        {
          title: 'Keyboard shortcuts',
          hint: '?',
          glyph: 'keyboard',
          run: () => shortcuts_dialog.open()
        }
      ]
    });
    document
      .getElementById('search-btn')
      ?.addEventListener('click', () => palette.open());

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
      f: {
        run: () =>
          /** @type {HTMLElement | null} */ (
            document.querySelector('.route:not([hidden]) .filters input')
          )?.focus()
      },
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
