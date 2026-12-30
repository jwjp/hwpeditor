import { revive } from "./desktop.ts";
import type { Lock } from "./lock.ts";

// Recent files and unsaved work, kept in this browser only.
export interface Recent { name: string; time: number; handle: FileSystemFileHandle | null; thumb: string; bytes?: Uint8Array }
/** With a lock, the bytes are readable only with the password of the document. */
export interface Draft { id: string; lock?: Lock; name: string; time: number; bytes: Uint8Array; format: "hwp" | "hwpx"; handle: FileSystemFileHandle | null }

let database: Promise<IDBDatabase> | undefined;
function open() {
  return (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("hanpen", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("recents", { keyPath: "name" });
      request.result.createObjectStore("drafts", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}
async function run<T>(store: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = action(db.transaction(store, mode).objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function recents(): Promise<Recent[]> {
  try {
    return (await run<Recent[]>("recents", "readonly", (store) => store.getAll())).map((one) => ({ ...one, handle: revive(one.handle) })).sort((a, b) => b.time - a.time);
  } catch {
    return [];
  }
}
export async function remember(recent: Recent) {
  try {
    await run("recents", "readwrite", (store) => store.put(recent));
    for (const { name } of (await recents()).slice(12)) await forget(name);
  } catch { /* Private windows may refuse. */ }
}
export const forget = (name: string) => run("recents", "readwrite", (store) => store.delete(name));

export const session = crypto.randomUUID();
// Held as long as this tab is open, so that other tabs can tell which drafts were left behind.
void navigator.locks?.request(`hanpen-${session}`, () => new Promise(() => {}));

export const saveDraft = (draft: Omit<Draft, "id">) => run("drafts", "readwrite", (store) => store.put({ ...draft, id: session }));
export const dropDraft = (id: string = session) => run("drafts", "readwrite", (store) => store.delete(id)).catch(() => {});
export async function leftDrafts(): Promise<Draft[]> {
  try {
    const held = new Set((await navigator.locks?.query())?.held?.map(({ name }) => name));
    return (await run<Draft[]>("drafts", "readonly", (store) => store.getAll())).filter(({ id }) => id !== session && !held.has(`hanpen-${id}`)).map((one) => ({ ...one, handle: revive(one.handle) }));
  } catch {
    return [];
  }
}
