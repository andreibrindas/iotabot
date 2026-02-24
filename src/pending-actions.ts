export interface PendingAction {
  actionId: string;
  sessionId: string;
  toolName: string;
  resolvedMeta: Record<string, unknown>;
  confirmMessage: string;
  createdAt: number;
}

const TTL_MS = 5 * 60 * 1000; // 5 minutes
const CLEANUP_INTERVAL_MS = 60 * 1000;

const pending = new Map<string, PendingAction>();

export function addPendingAction(action: PendingAction): void {
  pending.set(action.actionId, action);
}

export function getPendingAction(actionId: string): PendingAction | undefined {
  const action = pending.get(actionId);
  if (!action) return undefined;
  if (Date.now() - action.createdAt > TTL_MS) {
    pending.delete(actionId);
    return undefined;
  }
  return action;
}

export function removePendingAction(actionId: string): void {
  pending.delete(actionId);
}

/** Atomically retrieve and remove a pending action (prevents double-confirm). */
export function claimPendingAction(actionId: string): PendingAction | undefined {
  const action = getPendingAction(actionId);
  if (!action) return undefined;
  pending.delete(actionId);
  return action;
}


export function removeSessionActions(sessionId: string): void {
  for (const [id, action] of pending) {
    if (action.sessionId === sessionId) {
      pending.delete(id);
    }
  }
}

// Periodic cleanup of expired actions
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [id, action] of pending) {
    if (now - action.createdAt > TTL_MS) {
      pending.delete(id);
    }
  }
}, CLEANUP_INTERVAL_MS);
cleanup.unref();
