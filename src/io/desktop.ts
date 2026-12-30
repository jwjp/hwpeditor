import { L, lang } from "../i18n.ts";

// The desktop app shows the same pages. Its Rust side opens and saves files, and gives out tokens
// for those that were chosen. They look like the browser's file handles to the rest of the code.

interface Tauri { core: { invoke<T>(command: string, input?: Record<string, unknown> | Uint8Array, options?: { headers: Record<string, string> }): Promise<T> } }
interface Chosen { token: string; name: string }

const tauri = (globalThis as { __TAURI__?: Tauri }).__TAURI__;
export const isDesktop = !!tauri;
const invoke: Tauri["core"]["invoke"] = (...all) => tauri!.core.invoke(...all);

class DesktopFile {
  readonly kind = "file";
  readonly token: string;
  readonly name: string;
  constructor({ token, name }: Chosen) { this.token = token; this.name = name; }
  requestPermission = undefined;
  async getFile() { return new File([await invoke<ArrayBuffer>("read_document", { token: this.token })], this.name); }
  async createWritable() {
    let bytes = new Uint8Array();
    return {
      write: async (data: Uint8Array) => { bytes = new Uint8Array(data); },
      close: () => invoke<void>("save_document", bytes, { headers: { token: this.token } }),
    };
  }
}
const asHandle = (chosen: Chosen) => new DesktopFile(chosen) as unknown as FileSystemFileHandle;
/** Handles come back from the browser's storage as plain data. */
export const revive = <T extends FileSystemFileHandle | null>(handle: T): T => (isDesktop && handle && "token" in handle ? asHandle(handle as unknown as Chosen) as T : handle);
const chosen = (one: Chosen | null) => {
  if (!one) throw new DOMException("", "AbortError");
  return asHandle(one);
};

/** Before anything else: file windows of the system, links to the browser, and the language. Returns false when another page is loaded instead. */
export function startDesktop(): boolean {
  if (!isDesktop) return true;
  const wanted = localStorage.getItem("hanpen-lang") ?? (navigator.language.startsWith("ko") ? "ko" : "en");
  if (wanted !== lang) { location.replace(wanted === "ko" ? "/" : "/en/"); return false; }
  window.showOpenFilePicker = async () => [chosen(await invoke<Chosen | null>("pick_document", { label: L("한글 문서, PDF", "Hangul documents, PDF") }))];
  window.showSaveFilePicker = async (options) => chosen(await invoke<Chosen | null>("pick_save", { name: (options as { suggestedName: string }).suggestedName }));
  const follow = (url: string) => void invoke("open_link", { url }).catch(console.warn);
  window.open = (url) => { if (url) follow(String(url)); return null; };
  addEventListener("click", (event) => {
    const link = (event.target as Element).closest?.<HTMLAnchorElement>("a[href]");
    if (!link || link.download) return;
    if (link.hreflang) localStorage.setItem("hanpen-lang", link.hreflang);
    else if (link.target === "_blank") { event.preventDefault(); follow(link.origin === location.origin ? `https://jiwon.io/hwpeditor${link.pathname}` : link.href); }
  }, true);
  return true;
}
/** The document that the app was started with. */
export async function startupFile(): Promise<FileSystemFileHandle | null> {
  if (!isDesktop) return null;
  const one = await invoke<Chosen | null>("startup_document");
  return one && asHandle(one);
}

/** The place of a dropped file, which only the app can find out. Without it, saving would ask where to, and an update could not open the document again. */
export async function droppedFile(file: File): Promise<FileSystemFileHandle | null> {
  const shell = isDesktop && window.chrome?.webview;
  if (!shell || !shell.postMessageWithAdditionalObjects) return null;
  const answer = new Promise<Chosen | null>((resolve) => addEventListener("shelldrop", (event) => resolve((event as CustomEvent<Chosen | null>).detail), { once: true }));
  // Only text gets past the handler that Tauri has for these messages.
  shell.postMessageWithAdditionalObjects("drop", [file]);
  const one = await answer;
  return one && asHandle(one);
}

let shown = "";
/** The source is the file that the document came from. It is opened again after an update. */
export function showState(title: string, unsaved: boolean, source: FileSystemFileHandle | null) {
  if (!isDesktop) return;
  const state = { title, unsaved, token: (source as { token?: string } | null)?.token ?? null };
  if (shown === JSON.stringify(state)) return;
  shown = JSON.stringify(state);
  void invoke("show_state", state).catch(console.warn);
}
export function onClose(mayLeave: () => Promise<boolean>) {
  let asking = false;
  (window as { hanpenClose?: () => void }).hanpenClose = async () => {
    if (asking) return;
    asking = true;
    if (await mayLeave()) await invoke("close_window");
    asking = false;
  };
}
export const prepareUpdate = () => invoke<string | null>("prepare_update");
/** Closes every window. Returns false when another one holds unsaved work. */
export const installUpdate = () => invoke<void>("install_update").then(() => true, (error) => { if (error === "unsaved") return false; throw error; });
