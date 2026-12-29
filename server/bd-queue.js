import { AsyncLocalStorage } from 'node:async_hooks';

const INTERACTIVE_BURST_LIMIT = 4;

/**
 * @typedef {'interactive' | 'background'} BdPriority
 * @typedef {{ operation: () => Promise<any>, resolve: (value: any) => void, reject: (error: unknown) => void }} Task
 */

/** @type {Task[]} */
const interactive = [];
/** @type {Task[]} */
const background = [];
let is_running = false;
let interactive_burst = 0;
/** @type {AsyncLocalStorage<true>} */
const TURN = new AsyncLocalStorage();

/**
 * Run an operation when no other one runs `bd`. Dolt embedded mode can crash
 * when multiple `bd` processes run concurrently against the same workspace.
 *
 * An operation that needs several `bd` calls keeps its turn for all of them:
 * what it does in here does not queue again.
 *
 * Interactive work is dequeued before watcher-driven list refreshes. A bounded
 * burst prevents background refreshes from starving under sustained activity.
 *
 * @template T
 * @param {() => Promise<T>} operation
 * @param {BdPriority} [priority]
 * @returns {Promise<T>}
 */
export function inBdTurn(operation, priority = 'interactive') {
  if (TURN.getStore()) {
    return operation();
  }
  return new Promise((resolve, reject) => {
    const queue = priority === 'background' ? background : interactive;
    queue.push({ operation, resolve, reject });
    void pump();
  });
}

/** Run the waiting operations one at a time. */
async function pump() {
  if (is_running) {
    return;
  }
  is_running = true;
  try {
    for (;;) {
      const task = nextTask();
      if (!task) {
        break;
      }
      try {
        task.resolve(await TURN.run(true, task.operation));
      } catch (err) {
        task.reject(err);
      }
    }
  } finally {
    is_running = false;
  }
}

/**
 * Select the next task while keeping background work bounded.
 *
 * @returns {Task | undefined}
 */
function nextTask() {
  if (interactive.length === 0) {
    interactive_burst = 0;
    return background.shift();
  }
  if (background.length === 0) {
    interactive_burst = 0;
    return interactive.shift();
  }
  if (interactive_burst >= INTERACTIVE_BURST_LIMIT) {
    interactive_burst = 0;
    return background.shift();
  }
  interactive_burst += 1;
  return interactive.shift();
}
