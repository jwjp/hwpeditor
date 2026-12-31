import "./style.css";
import { Editor } from "./editor/editor.ts";
import { PageView } from "./editor/view.ts";
import { startEngine } from "./engine/engine.ts";
import { L } from "./i18n.ts";
import { offerMarkdown, placeContent } from "./ui/tools.ts";
import { droppedFile, installUpdate, isDesktop, onClose, prepareUpdate, showState, startDesktop, startupFile } from "./io/desktop.ts";
import { Files, baseName } from "./io/files.ts";
import { dropDraft } from "./io/store.ts";
import { buildTemplate, type Template } from "./io/templates.ts";
import { isMac, keyLabel, makeCommands, type Shell } from "./ui/commands.ts";
import * as dialogs from "./ui/dialogs.ts";
import { Home, seal } from "./ui/home.ts";
import { icon } from "./ui/icons.ts";
import { Inspector } from "./ui/inspector.ts";
import { closePopover, dialog, home, openMenu, toast } from "./ui/kit.ts";
import { Panels } from "./ui/panels.ts";
import { Ruler } from "./ui/ruler.ts";
import { Toolbar } from "./ui/toolbar.ts";
import { debounce, h, length } from "./util.ts";

const stays = startDesktop();
const editor = new Editor();
const view = new PageView(editor);
const files = new Files(editor);
const panels = new Panels(editor, view);
const inspector = new Inspector(editor, view);
const ruler = new Ruler(editor, view);
home.focus = () => { if (!app.classList.contains("at-home")) view.focus(); };

const setTheme = (theme: string) => {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("hanpen-theme", theme);
};
const isDark = () => (document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";

const shell: Shell = {
  editor, view, files,
  panel: (name) => panels.show(name),
  inspector: (show = !!inspector.element.hidden) => { inspector.element.hidden = !show; localStorage.setItem("hanpen-inspector", show ? "1" : "0"); inspector.render(); },
  tab: (name) => inspector.show(name),
  findText: (text) => panels.lookFor(text),
  home: () => showHome(),
  palette,
  shortcuts,
  about,
  theme: () => setTheme(isDark() ? "light" : "dark"),
  darkPaper: () => { document.documentElement.toggleAttribute("data-dark-paper"); view.redraw(); },
};
const commands = makeCommands(shell);
const toolbar = new Toolbar(editor, commands);
const start = new Home(files, (template) => void create(template));

start.onTheme = shell.theme;

// Top

const nameInput = h("input", { class: "doc-name", type: "text", "aria-label": L("문서 이름", "Document name"), spellcheck: false, onchange: () => { editor.name = nameInput.value.trim(); editor.handle = null; title(); }, onkeydown: (event: KeyboardEvent) => { if (event.key === "Enter") { event.preventDefault(); home.focus(); } } });
const state = h("span", { class: "save-state", role: "status" });
const badge = h("span", { class: "badge" });
const menubar = h("div", { class: "menubar", role: "menubar" }, ...commands.menus.map(([label, ids]) => {
  const button = h("button", { type: "button", role: "menuitem", "aria-haspopup": "menu", onclick: () => openMenu(button, ids.map(commands.entry)), onpointerenter: () => { if (document.querySelector(".popover.menus") && menubar.querySelector('[aria-expanded="true"]') && button.getAttribute("aria-expanded") !== "true") button.click(); }, onkeydown: (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step) { const all = [...menubar.children] as HTMLElement[]; all[(all.indexOf(button) + step + all.length) % all.length].focus(); }
    if (event.key === "ArrowDown") { event.preventDefault(); button.click(); }
  } }, label);
  return button;
}));
const round = (id: string) => { const { label, icon: face, run, keys } = commands.get(id); return h("button", { type: "button", class: "tool", title: keys ? `${label} (${keyLabel(keys)})` : label, "aria-label": label, onclick: run }, icon(face!)); };
const saveButton = h("span", { class: "split" },
  h("button", { type: "button", class: "button primary", onclick: () => void files.save() }, icon("save", 18), h("span", {}, L("저장", "Save"))),
  h("button", { type: "button", class: "button primary", "aria-label": L("다른 형식으로 저장", "Save in another format"), onclick: (event: Event) => openMenu(event.currentTarget as HTMLElement, ["save-hwpx", "save-hwp", "export-docx", "export-md", "export-png", "-", "print", "password"].map(commands.entry)) }, icon("down", 12)));
const top = h("header", { class: "top" },
  h("button", { type: "button", class: "brand", "aria-label": L("한펜 첫 화면", "Hanpen start page"), onclick: () => showHome() }, seal(30)),
  h("div", { class: "titles" }, h("div", { class: "title-row" }, nameInput, badge, state), menubar),
  h("button", { type: "button", class: "command-button", onclick: palette }, icon("search", 16), h("span", {}, L("명령 찾기", "Search commands")), h("kbd", {}, keyLabel("Mod+Shift+P"))),
  round("theme"), round("inspector"), saveButton);

// Bottom

const pageButton = h("button", { type: "button", onclick: () => void goTo() });
const counts = h("span", { class: "wide-only" });
const place = h("span", { class: "wide-only" });
const mode = h("button", { type: "button", class: "wide-only", onclick: () => { editor.overwrite = !editor.overwrite; status(); } });
const zoom = h("button", { type: "button", "aria-label": L("보기 배율", "Zoom"), onclick: () => openMenu(zoom, [...["fit-width", "fit-page"].map(commands.entry), "-", ...[50, 75, 100, 125, 150, 200, 300].map((percent) => ({ label: `${percent}%`, checked: Math.round(view.zoom * 100) === percent, run: () => view.setZoom(percent / 100) }))]) });
const small = (id: string) => { const { label, icon: face, run } = commands.get(id); return h("button", { type: "button", "aria-label": label, title: label, onclick: run }, icon(face!, 16)); };
const bottom = h("footer", { class: "status" }, pageButton, counts, place, h("span", { class: "grow" }), mode, small("zoom-out"), zoom, small("zoom-in"));

const readOnlyNote = h("div", { class: "notice", hidden: true }, icon("lock", 16), L("배포용 문서입니다. 읽고 인쇄할 수 있지만 고칠 수는 없습니다.", "The author locked this document. It can be read and printed, but not changed."));
let stopWork: (() => void) | undefined;
const progress = h("div", { class: "progress", hidden: true, role: "status" }, h("div", { class: "progress-card" }, seal(44), h("p", {}), h("div", { class: "bar" }, h("i", {})), h("button", { type: "button", class: "button", hidden: true, onclick: () => stopWork?.() }, L("취소", "Cancel"))));
const drop = h("div", { class: "drop", hidden: true }, h("div", {}, icon("open", 40), h("strong", {}, L("여기에 놓으면 엽니다", "Drop to open"))));
const main = h("div", { class: "work" }, panels.rail, panels.element, h("div", { class: "canvas" }, readOnlyNote, ruler.element, view.scroller), inspector.element);
const app = h("div", { class: "app at-home" }, top, toolbar.element, main, bottom, start.element);
document.querySelector("#loading")?.remove();
document.body.append(app, progress, drop);

// State

function title() {
  nameInput.value = baseName(editor.name) || "";
  nameInput.placeholder = L("제목 없음", "Untitled");
  badge.textContent = editor.format.toUpperCase();
  state.textContent = editor.readOnly || (fresh && !editor.dirty) ? "" : editor.dirty ? L("저장 안 됨", "Not saved") : L("저장됨", "Saved");
  state.classList.toggle("dirty", editor.dirty);
  document.title = editor.ready && !app.classList.contains("at-home") ? `${editor.dirty ? "● " : ""}${editor.name || L("제목 없음", "Untitled")} - ${L("한펜", "Hanpen")}` : pageTitle;
  showState(document.title, editor.ready && editor.dirty, editor.ready ? files.source : null);
}
const pageTitle = document.title;
let shownPage = 0;
/** A new document that was never saved. */
let fresh = false;
function status() {
  if (!editor.ready) return;
  pageButton.textContent = L(`${shownPage + 1} / ${editor.doc.pageCount}쪽`, `Page ${shownPage + 1} of ${editor.doc.pageCount}`);
  zoom.textContent = `${Math.round(view.zoom * 100)}%`;
  mode.textContent = editor.overwrite ? L("수정", "Overwrite") : L("삽입", "Insert");
  const { table } = editor;
  let text = "";
  if (table && table.cell >= 0) {
    const cell = editor.doc.cells(table).find(({ cellIdx }) => cellIdx === table.cell);
    if (cell) text = L(`${String.fromCharCode(65 + (cell.col % 26))}${cell.row + 1} 셀`, `Cell ${String.fromCharCode(65 + (cell.col % 26))}${cell.row + 1}`);
  } else if (editor.ctx.t === "hf") text = editor.ctx.header ? L("머리말", "Header") : L("꼬리말", "Footer");
  else if (editor.ctx.t === "note") text = L("각주", "Footnote");
  else if (editor.doc.sectionCount > 1) text = L(`${editor.ctx.sec + 1}구역`, `Section ${editor.ctx.sec + 1}`);
  place.textContent = text;
}
const count = debounce(700, () => {
  if (!editor.ready) return;
  let text = "";
  if (!editor.collapsed && !editor.block && !editor.object) {
    const chosen = length(editor.doc.textOf(editor.range).replace(/\n/g, ""));
    text = L(`${chosen.toLocaleString()}자 선택`, `${chosen.toLocaleString()} characters selected`);
  } else {
    const all = JSON.parse(editor.doc.raw.getTextFileUnicode() || '""') as string | { text?: string };
    text = L(`${length((typeof all === "string" ? all : all.text ?? "").replace(/[\r\n]/g, "")).toLocaleString()}자`, `${length((typeof all === "string" ? all : all.text ?? "").replace(/[\r\n]/g, "")).toLocaleString()} characters`);
  }
  counts.textContent = text;
});
let queued = 0;
const refresh = () => (queued ||= requestAnimationFrame(() => {
  queued = 0;
  toolbar.update();
  inspector.render();
  status();
  title();
}));
// The page of the caret after it moved, and the visible one after scrolling.
editor.on("selection", () => { shownPage = editor.caretRect?.pageIndex ?? view.page; refresh(); count(); });
editor.on("content", () => { refresh(); count(); });
editor.on("saved", () => { fresh = false; title(); });
editor.on("document", () => (fresh = false));
view.onZoom = () => { status(); ruler.draw(); };
view.onPage = () => { shownPage = view.page; status(); panels.mark(); ruler.draw(); };
view.onContext = (event) => openMenu({ x: event.clientX, y: event.clientY }, commands.context());
view.onImage = (images, at) => void dialogs.insertImages(editor, images, at);
view.onOpenObject = (object) => { if (object.type === "equation") void dialogs.editEquation(editor, object); else shell.inspector(true); };
view.onKey = commands.onKey;
let told = 0;
editor.onReadOnly = () => { if (Date.now() - told > 4000) { told = Date.now(); toast(L("배포용 문서라서 고칠 수 없습니다", "This document is locked, so it cannot be changed")); } };
editor.onMarkdown = (text, isLast) => offerMarkdown(editor, files, text, isLast);
editor.onLarge = (model) => void placeContent(editor, files, model, L("붙이기", "Paste"));
view.onCellNote = (note) => void dialogs.editCellNote(editor, note);
editor.onError = (error) => {
  console.error(error);
  if (error instanceof WebAssembly.RuntimeError || /unreachable|recursive use/.test(String(error))) {
    // The engine cannot be trusted after this. The last draft can be opened again after loading the page anew.
    void dialog({ title: L("편집 엔진이 멈췄습니다", "The editing engine stopped"), body: h("p", {}, L("다시 시작하면 마지막으로 임시 저장된 내용을 첫 화면에서 이어서 쓸 수 있습니다.", "After a restart, you can continue from the last draft on the start page.")), ok: L("다시 시작", "Restart"), cancel: null }).then(() => { editor.dirty = false; location.reload(); });
  } else toast(L("이 작업은 할 수 없습니다. ", "This is not possible. ") + String((error as Error)?.message ?? error).slice(0, 160), { kind: "error" });
};

// Documents

files.progress = (part, text, stop) => {
  const starts = part !== null && progress.hidden, ends = part === null && !progress.hidden;
  progress.hidden = part === null;
  stopWork = stop;
  const button = progress.querySelector("button")!, shown = !button.hidden;
  button.hidden = !stop;
  // Keys must not reach the document behind it. Safari leaves the focus where it was, so it is taken away as well.
  if (starts) { app.inert = true; if (app.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); }
  if (ends) { app.inert = false; if (!app.classList.contains("at-home") && !document.querySelector("dialog[open]")) view.focus(); }
  if (part === null) return;
  if (stop && !shown) button.focus();
  progress.querySelector("p")!.textContent = text ?? L("편집 엔진을 준비하는 중 (처음 한 번)", "Getting the editor ready (first time only)");
  progress.querySelector("i")!.style.width = `${part * 100}%`;
};
panels.progress = files.progress;
files.onOpened = () => {
  app.classList.remove("at-home");
  readOnlyNote.hidden = !editor.readOnly;
  start.element.hidden = true;
  if (innerWidth < 900) inspector.element.hidden = true;
  view.setZoom(1);
  if (view.scroller.clientWidth < 850) view.setFit("width");
  refresh();
  count();
  view.focus();
};
async function create(template: Template) {
  if (!(await files.mayLeave())) return;
  try {
    files.progress(0);
    await startEngine((part) => files.progress(part));
    void dropDraft();
    editor.open(buildTemplate(template), template.id === "blank" ? "" : template.name);
    fresh = true;
    files.source = null;
    files.onOpened();
  } catch (error) {
    editor.onError(error);
  } finally {
    files.progress(null);
  }
}
function showHome() {
  closePopover();
  app.classList.add("at-home");
  start.element.hidden = false;
  start.onBack = editor.ready ? () => { app.classList.remove("at-home"); start.element.hidden = true; title(); view.schedule(); view.focus(); } : null;
  title();
  void start.show();
}
async function goTo() {
  const input = h("input", { type: "number", min: 1, max: editor.doc.pageCount, value: String(view.page + 1), required: true });
  const page = await dialog({ title: L("쪽으로 가기", "Go to page"), body: h("div", {}, input), ok: L("가기", "Go"), read: () => input.valueAsNumber });
  if (page) view.goToPage(page - 1);
}

// Commands by name

function palette() {
  if (!editor.ready || app.classList.contains("at-home")) return;
  const all = commands.menus.flatMap(([menu, ids]) => ids.filter((id) => id !== "-").map((id) => ({ menu, ...commands.get(id) }))).filter((one, at, list) => list.findIndex(({ id }) => id === one.id) === at && one.id !== "palette");
  const list = h("div", { class: "palette-list", role: "listbox" });
  let at = 0;
  const show = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = all.filter(({ label, menu, id }) => words.every((word) => `${label} ${menu} ${id}`.toLowerCase().includes(word))).sort((a, b) => Number(b.label.toLowerCase().startsWith(words[0] ?? "")) - Number(a.label.toLowerCase().startsWith(words[0] ?? "")));
    at = Math.max(0, Math.min(at, found.length - 1));
    list.replaceChildren(...(found.length ? found.map((one, index) => h("button", { type: "button", role: "option", "aria-selected": String(index === at), disabled: commands.state(one.off), onclick: () => { element.close(); one.run(); } }, one.icon ? icon(one.icon, 18) : h("span", { class: "lead" }), h("span", {}, one.label), h("small", {}, one.menu), one.keys && h("kbd", {}, keyLabel(one.keys)))) : [h("p", { class: "hint" }, L("맞는 명령이 없습니다", "No matching command"))]));
    list.children[at]?.scrollIntoView({ block: "nearest" });
  };
  const input = h("input", { type: "search", placeholder: L("무엇을 할까요? 예: 표, 각주, 쪽 번호", "What do you want to do?"), "aria-label": L("명령 찾기", "Search commands"), oninput: () => { at = 0; show(); }, onkeydown: (event: KeyboardEvent) => {
    if (event.isComposing) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step) { event.preventDefault(); at = (at + step + list.childElementCount) % list.childElementCount; list.querySelectorAll("button").forEach((button, index) => button.setAttribute("aria-selected", String(index === at))); list.children[at]?.scrollIntoView({ block: "nearest" }); }
    if (event.key === "Enter") { event.preventDefault(); (list.children[at] as HTMLElement | undefined)?.click(); }
  } });
  const element = h("dialog", { class: "palette", "aria-label": L("명령 찾기", "Search commands"), onclose: () => { element.remove(); if (!document.querySelector("dialog[open]")) home.focus(); }, onpointerdown: (event: Event) => { if (event.target === element) element.close(); }, onkeydown: (event: Event) => event.stopPropagation() }, input, list);
  document.body.append(element);
  element.showModal();
  show();
  input.focus();
}
function shortcuts() {
  const rows = commands.menus.map(([menu, ids]) => [menu, ids.filter((id) => id !== "-").map(commands.get).filter(({ keys }) => keys)] as const).filter(([, list]) => list.length);
  void dialog({ title: L("단축키", "Keyboard shortcuts"), wide: true, cancel: null, body: h("div", { class: "shortcut-grid" }, ...rows.map(([menu, list]) => h("section", {}, h("h3", {}, menu), ...list.map(({ label, keys }) => h("p", {}, h("span", {}, label), h("kbd", {}, keyLabel(keys!)))))),
    h("section", {}, h("h3", {}, L("표", "Tables")), ...([[L("다음 셀, 이전 셀", "Next or previous cell"), "Tab, Shift+Tab"], [L("셀 여러 개 고르기", "Select several cells"), L("끌기, F5", "Drag, F5")], [L("칸 너비, 줄 높이", "Resize"), L("선을 끌기", "Drag a line")]] as [string, string][]).map(([label, keys]) => h("p", {}, h("span", {}, label), h("kbd", {}, keys))))) });
}
function about() {
  void dialog({ title: L("한펜 정보", "About Hanpen"), cancel: null, body: h("div", { class: "about" }, seal(56), h("h3", {}, L("한펜", "Hanpen"), h("small", {}, ` ${__VERSION__}`)),
    h("p", {}, L("브라우저에서 HWP와 HWPX를 읽고 고치는 오픈소스 편집기입니다. 문서는 서버로 보내지 않습니다.", "An open-source editor for HWP and HWPX in the browser. Documents are never sent to a server.")),
    h("p", {}, L("문서 처리에는 edwardkim의 rhwp(MIT)를, 화면에는 Pretendard와 공개 한글 글꼴(OFL)을 씁니다.", "Documents are handled by rhwp by edwardkim (MIT). Pretendard and open Korean fonts (OFL) are used for display.")),
    h("p", { class: "hint" }, L("본 제품은 한글과컴퓨터의 한/글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다. 한글과컴퓨터와 관련이 없습니다.", "Developed with reference to the published HWP file format documents by Hancom. Not affiliated with Hancom.")),
    h("p", {}, h("a", { href: "https://github.com/jwjp/hwpeditor", target: "_blank", rel: "noopener" }, "GitHub"), " · ", h("a", { href: `${import.meta.env.BASE_URL}licenses.txt`, target: "_blank" }, L("라이선스", "Licenses")))) });
}

// Window

addEventListener("keydown", (event) => {
  // While a Korean letter is being put together, keys arrive twice: for the input method, and then for real.
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || document.querySelector("dialog[open]")) return;
  if (app.classList.contains("at-home")) {
    if ((isMac ? event.metaKey : event.ctrlKey) && event.code === "KeyO") { event.preventDefault(); void files.pick(); }
    return;
  }
  const inField = (event.target as Element).closest?.("input, textarea, select") && event.target !== view.input;
  if (inField && !(event.ctrlKey || event.metaKey || /^F\d/.test(event.key))) return;
  if (inField && /^Key[ACVXZY]$/.test(event.code)) return;
  if (commands.onKey(event)) event.preventDefault();
});
const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
let depth = 0;
addEventListener("dragenter", (event) => { if (carriesFiles(event)) { depth++; drop.hidden = false; } });
addEventListener("dragleave", (event) => { if (carriesFiles(event) && --depth <= 0) { depth = 0; drop.hidden = true; } });
addEventListener("dragover", (event) => { if (carriesFiles(event)) event.preventDefault(); });
addEventListener("drop", async (event) => {
  depth = 0;
  drop.hidden = true;
  if (!carriesFiles(event)) return;
  event.preventDefault();
  const list = [...event.dataTransfer!.files];
  const item = event.dataTransfer!.items[0] as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemFileHandle | null> };
  const pending = item?.getAsFileSystemHandle?.().catch(() => null);
  if (list.length && list.every(({ type }) => type.startsWith("image/")) && !app.classList.contains("at-home")) return void dialogs.insertImages(editor, list, null);
  if (list[0]) void files.openFile(list[0], (await droppedFile(list[0])) ?? (await pending) ?? null);
});
addEventListener("beforeunload", (event) => { if (editor.ready && editor.dirty) event.preventDefault(); });
window.launchQueue?.setConsumer(async ({ files: handles }) => { if (handles[0]) void files.openFile(await handles[0].getFile(), handles[0]); });

// Officeview, on the same site, can hand over the document that it shows. Nothing is kept on the way.
if (opener && new URLSearchParams(location.search).has("handover")) {
  history.replaceState(null, "", location.pathname);
  const receive = (event: MessageEvent<{ type?: string; name?: string; bytes?: Uint8Array }>) => {
    if (event.origin !== location.origin || event.source !== opener || event.data?.type !== "hanpen-open" || !(event.data.bytes instanceof Uint8Array)) return;
    removeEventListener("message", receive);
    void files.open(event.data.bytes, String(event.data.name ?? ""));
  };
  addEventListener("message", receive);
  try { (opener as Window).postMessage({ type: "hanpen-ready" }, location.origin); } catch { /* It was closed meanwhile. */ }
}

inspector.element.hidden = localStorage.getItem("hanpen-inspector") === "0";
showHome();
// The engine is fetched in the background once the page stands, so that the first document opens sooner.
if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) setTimeout(() => void startEngine().catch(() => {}), 1200);
if (isDesktop && stays) {
  onClose(() => files.mayLeave());
  void startupFile().then(async (handle) => { if (handle) await files.openFile(await handle.getFile(), handle); }).catch((error) => editor.onError(error));
  const offer = (text: string) => toast(text, { time: 60_000, action: [L("다시 시작해 설치", "Restart to install"), async () => {
    if (!(await files.mayLeave())) return;
    try {
      if (!(await installUpdate())) offer(L("다른 창에 저장하지 않은 내용이 있습니다. 그 창에서 저장하거나 닫은 뒤 설치하세요.", "Another window has unsaved changes. Save them there or close it, then install."));
    } catch (error) { editor.onError(error); }
  }] });
  setTimeout(() => void prepareUpdate().then((version) => {
    if (version) offer(L(`새 버전 ${version}을 받았습니다`, `Version ${version} is ready`));
  }).catch(console.warn), 8000);
} else if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
if (import.meta.env.MODE === "test" || new URLSearchParams(location.search).has("debug")) Object.assign(window, { hanpen: { editor, view, files, commands } });
