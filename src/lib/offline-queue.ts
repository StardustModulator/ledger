import type { TxForm } from "@/app/(app)/transactions/actions";

/**
 * Quick-adds made without a connection wait here (in this browser only) and are sent the next
 * time the app is online. Each item carries a client id so a retried send can't duplicate it.
 */
export type QueuedItem =
  | { id: string; at: number; form: TxForm }
  /** Captured on the offline page as plain text ("chai 40"), parsed when syncing. */
  | { id: string; at: number; text: string; date: string };

const KEY = "ledger:queue";
const listeners = new Set<() => void>();

export function readQueue(): QueuedItem[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as QueuedItem[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(items: QueuedItem[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable: nothing more we can do */
  }
  listeners.forEach((l) => l());
}

export const newClientId = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

export function enqueue(form: TxForm): void {
  const id = form.clientId ?? newClientId();
  writeQueue([...readQueue(), { id, at: Date.now(), form: { ...form, clientId: id } }]);
}

export function dequeue(id: string): void {
  writeQueue(readQueue().filter((i) => i.id !== id));
}

export function subscribeQueue(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** True when a save failed because the network is unreachable (as opposed to a server answer). */
export const looksOffline = (error: unknown) =>
  (typeof navigator !== "undefined" && !navigator.onLine) ||
  (error instanceof TypeError && /fetch|network|load/i.test(error.message));
