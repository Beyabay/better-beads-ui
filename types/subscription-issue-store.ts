/**
 * SubscriptionIssueStore interface definitions.
 * File is .ts by design: interfaces only.
 */
import type { Issue } from './subscriptions.js';

/**
 * One subscription == one store.
 * Stores own normalized items for a single subscription id and expose
 * a stable, sorted snapshot for rendering.
 */
export interface SubscriptionIssueStore {
  /** Client-chosen subscription id this store belongs to. */
  readonly id: string;

  /**
   * Subscribe to store changes. Applied changes are coalesced until the next
   * render frame when available, so one listener notification may represent
   * multiple push messages. Returns an unsubscribe function.
   */
  subscribe(listener: () => void): () => void;

  /**
   * Apply a push message (snapshot, upsert, delete). The store must be
   * idempotent and ignore stale updates using `revision` and `updated_at`.
   */
  applyPush(msg: SnapshotMsg | UpsertMsg | DeleteMsg): void;

  /** Take the next snapshot whatever its revision: the connection is new. */
  expectSnapshot(): void;

  /** Whether the first snapshot has arrived. Until then the list is unknown. */
  hasSnapshot(): boolean;

  /** Stable, read-only snapshot of issues for rendering. */
  snapshot(): readonly Issue[];

  /** Convenience helpers for tests and lookups. */
  size(): number;
  getById(id: string): Issue | undefined;

  /** Release references and listeners when the owning view unmounts. */
  dispose(): void;
}

/** Factory signature for creating subscription stores. */
export interface CreateSubscriptionIssueStore {
  (id: string): SubscriptionIssueStore;
}

export type SnapshotMsg = {
  type: 'snapshot';
  id: string;
  revision: number;
  issues: Issue[];
};

export type UpsertMsg = {
  type: 'upsert';
  id: string;
  revision: number;
  issue: Issue;
};

export type DeleteMsg = {
  type: 'delete';
  id: string;
  revision: number;
  issue_id: string;
};
