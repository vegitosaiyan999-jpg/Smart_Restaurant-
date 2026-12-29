import { openDB, type IDBPDatabase } from "idb";

/**
 * KDS offline resilience.
 *
 * Active tickets are cached in IndexedDB so the board still renders when the
 * WiFi drops. Chef taps made while offline are queued (with a stable idempotency
 * id per action) in localStorage and flushed to /api/kds/sync when the socket
 * reconnects. The queue survives a page refresh because localStorage persists.
 */

export type QueuedAction = {
  orderId: string;
  status: "PREPARING" | "READY" | "SERVED";
  clientActionId: string;
  queuedAt: string;
};

const DB_NAME = "smart-restaurant-kds";
const QUEUE_KEY = "sro_kds_queue";
const CACHE_KEY = "sro_kds_cache";

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("orders")) db.createObjectStore("orders");
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      },
    }).catch(() => {
      // IndexedDB may be unavailable (private mode); fall back to memory only.
      dbPromise = null;
      throw new Error("IndexedDB unavailable");
    });
  }
  return dbPromise;
}

/** Cache the active ticket list so an offline reload still shows the board. */
export async function cacheActiveOrders(orders: unknown[]): Promise<void> {
  try {
    const db = await getDb();
    await db.put("meta", orders, CACHE_KEY);
  } catch {
    // Non-fatal: the board still works from in-memory state.
  }
}

export async function readCachedOrders<T>(): Promise<T[] | null> {
  try {
    const db = await getDb();
    const value = await db.get("meta", CACHE_KEY);
    return Array.isArray(value) ? (value as T[]) : null;
  } catch {
    return null;
  }
}

/** Read the offline action queue. */
export function readQueue(): QueuedAction[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? (JSON.parse(raw) as QueuedAction[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeQueue(actions: QueuedAction[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(actions));
  } catch {
    // Ignore quota/private-mode errors; the queue is best-effort.
  }
}

/** Append a chef action to the offline queue (idempotent per action id). */
export function enqueueAction(action: QueuedAction): QueuedAction[] {
  const queue = readQueue();
  if (!queue.some((a) => a.clientActionId === action.clientActionId)) {
    queue.push(action);
    writeQueue(queue);
  }
  return queue;
}

export function removeQueuedAction(clientActionId: string): QueuedAction[] {
  const queue = readQueue().filter((a) => a.clientActionId !== clientActionId);
  writeQueue(queue);
  return queue;
}

export function clearQueue(): void {
  writeQueue([]);
}

/** Stable idempotency id so replaying a queued action can't duplicate a transition. */
export function makeClientActionId(orderId: string, status: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${orderId}-${status}-${random}`.slice(0, 100);
}
