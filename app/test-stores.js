import { createSubscriptionIssueStores } from './data/subscription-issue-stores.js';

/**
 * Issue stores for the test of a view. `storeOf` makes the store of a list the
 * first time a test asks for it.
 */
export function createTestIssueStores() {
  const issue_stores = createSubscriptionIssueStores();
  return {
    ...issue_stores,
    /**
     * @param {string} client_id
     * @returns {any}
     */
    storeOf(client_id) {
      if (!issue_stores.getStore(client_id)) {
        issue_stores.register(client_id);
      }
      return issue_stores.getStore(client_id);
    }
  };
}
