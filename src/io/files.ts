import { unzipSync } from "fflate";
import type { Editor } from "../editor/editor.ts";
import { HwpDocument, startEngine } from "../engine/engine.ts";
import { readModel, type Model } from "../convert/model.ts";
import type { SheetKind } from "../convert/book.ts";
import { decodeText, fromText } from "../convert/from-text.ts";
import { L } from "../i18n.ts";
import { dialog, field, textInput, toast } from "../ui/kit.ts";
import { debounce, download, h } from "../util.ts";
import { lock, unlock } from "./lock.ts";
import { dropDraft, forget, remember, saveDraft, type Draft } from "./store.ts";
import { writeDocument } from "./write.ts";

export type Kind = "hwp" | "hwpx" | "hml" | "pdf" | "docx" | "md" | "txt" | "xlsx" | "xls" | "csv";
/** Everything that can be opened, for the inputs that choose files. */
export const ACCEPT = ".hwp,.hwpx,.hml,.hwt,.hwtx,.docx,.xlsx,.xlsm,.xls,.xlsb,.csv,.tsv,.pdf,.md,.markdown,.txt";
export const SHEETS = ".xlsx,.xlsm,.xls,.xlsb,.csv,.tsv";
/** These become a new document, because they cannot be written back. */
const FOREIGN: Kind[] = ["pdf", "docx", "md", "txt", "xlsx", "xls", "csv"];
type Other = "docx" | "md" | "txt" | SheetKind;
const isOther = (kind: Kind): kind is Other => kind !== "pdf" && FOREIGN.includes(kind);
const isSheet = (kind: Kind): kind is SheetKind => kind === "xlsx" || kind === "xls" || kind === "csv";
const holds = (bytes: Uint8Array, name: string) => { try { return Object.keys(unzipSync(bytes, { filter: (file) => file.name === name })).length > 0; } catch { return false; } };

/** Old and protected files of Word and Excel come in the same container as HWP. Names in it are stored in two bytes a letter. */
export function wordFile(bytes: Uint8Array): "old" | "sheet" | "locked" | null {
  const has = (name: string) => {
    for (let at = bytes.indexOf(name.charCodeAt(0)); at >= 0; at = bytes.indexOf(name.charCodeAt(0), at + 1)) {
      let index = 0;
      while (index < name.length && bytes[at + index * 2] === name.charCodeAt(index) && bytes[at + index * 2 + 1] === 0) index++;
      if (index === name.length) return true;
    }
    return false;
  };
  if (bytes[0] !== 0xd0 || has("FileHeader")) return null;
  return has("EncryptedPackage") ? "locked" : has("WordDocument") ? "old" : has("Workbook") || has("Book") ? "sheet" : null;
}
/** Tells the format from the content, because names are often wrong. Only plain text has nothing else to go by. */
export function kindOf(bytes: Uint8Array, name = ""): Kind | null {
  const start = (length: number, from = 0) => String.fromCharCode(...bytes.subarray(from, from + length));
  if (start(8) === "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1" || start(17) === "HWP Document File") { const old = wordFile(bytes); return old === "sheet" ? "xls" : old ? null : "hwp"; }
  if (start(5) === "%PDF-") return "pdf";
  if (start(2) === "PK") return start(200).includes("application/hwp+zip") || start(4000).includes("Contents/") || start(200).includes("mimetype") ? "hwpx" : holds(bytes, "word/document.xml") ? "docx" : holds(bytes, "xl/workbook.xml") ? "xlsx" : holds(bytes, "xl/workbook.bin") ? "xls" : null;
  if (/<\?xml[\s\S]*<HWPML/i.test(start(2000))) return "hml";
  const text = /\.(md|markdown|txt|csv|tsv)$/i.exec(name)?.[1].toLowerCase();
  if (text && (/^(\xFF\xFE|\xFE\xFF)/.test(start(2)) || !bytes.subarray(0, 8000).includes(0))) return text === "txt" ? "txt" : text === "csv" || text === "tsv" ? "csv" : "md";
  return null;
}

const message = (error: unknown) => String((error as Error)?.message ?? error);
const needsPassword = (error: unknown) => /비밀번호가 필요한|PASSWORD_REQUIRED/i.test(message(error));
const wrongPassword = (error: unknown) => /비밀번호가 일치하지 않|PASSWORD_INVALID/i.test(message(error));
export const baseName = (name: string) => name.replace(/\.(hwpx?|hml|hwt|hwtx|pdf|docx|xlsx|xlsm|xlsb|xls|csv|tsv|md|markdown|txt)$/i, "");

async function askPassword(name: string, wrong: boolean): Promise<string | undefined> {
  const input = textInput("", { type: "password", autocomplete: "off", required: true });
  return dialog({
    title: L("암호가 걸린 문서", "Protected document"),
    body: h("div", {}, h("p", { class: wrong ? "error" : "" }, wrong ? L("암호가 맞지 않습니다. 다시 입력하세요.", "That password is wrong. Try again.") : L(`‘${name}’을 열려면 암호가 필요합니다.`, `“${name}” needs a password.`)), field(L("암호", "Password"), input)),
    ok: L("열기", "Open"),
    read: () => input.value || undefined,
  });
}

/** Takes the password off a file of Word or Excel, and returns other files as they are. No answer means that the user gave up. */
export async function unprotected(bytes: Uint8Array, name: string, progress: Files["progress"] = () => {}): Promise<Uint8Array | null> {
  const old = bytes[0] === 0xd0 ? wordFile(bytes) : null;
  if (old !== "locked" && old !== "sheet") return bytes;
  const { lockOf, open, OPEN_TO_ALL } = await import("./unlock/index.ts"), kind = lockOf(bytes);
  if (!kind) return bytes;
  let found = open(bytes, kind, OPEN_TO_ALL);
  for (let wrong = false; found === "wrong"; wrong = true) {
    progress(null);
    const password = await askPassword(name, wrong);
    if (password === undefined) return null;
    progress(1, L("암호를 확인하는 중", "Checking the password"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    found = open(bytes, kind, password);
  }
  progress(null);
  if (found === "unsupported") throw new Error(L("이 파일의 보호 방식은 풀 수 없습니다. 워드나 엑셀에서 암호 없이 저장한 뒤 열어 주세요.", "This kind of protection is not supported. Save the file without a password in Word or Excel first."));
  return found;
}

/** Sheets ask which part to take, so there may be no answer. */
async function readForeign(bytes: Uint8Array, kind: Other, name: string, room: number | null): Promise<Model | null> {
  if (isSheet(kind)) return (await import("../ui/sheet.ts")).chooseSheet(bytes, baseName(name), kind, room);
  if (kind === "docx") return (await import("../convert/from-docx.ts")).fromDocx(bytes);
  return kind === "txt" ? fromText(decodeText(bytes)) : readMarkdown(decodeText(bytes));
}
export async function readMarkdown(text: string): Promise<Model> {
  const [{ fromMarkdown }, { fromHtml }] = await Promise.all([import("../convert/from-markdown.ts"), import("../convert/from-html.ts")]);
  return fromMarkdown(text, (html) => fromHtml(html).sections[0].blocks);
}

export class Files {
  private editor: Editor;
  /** The file that the document came from, also when it cannot be saved there. */
  source: FileSystemFileHandle | null = null;
  onOpened = () => {};
  /** With `stop`, the user can end the work. */
  progress: (part: number | null, text?: string, stop?: () => void) => void = () => {};

  constructor(editor: Editor) {
    this.editor = editor;
    const later = debounce(3000, () => void this.keepDraft());
    editor.on("content", later);
  }

  /** Asks before unsaved work is replaced. */
  async mayLeave(): Promise<boolean> {
    if (!this.editor.ready || !this.editor.dirty) return true;
    return !!(await dialog({
      title: L("저장하지 않은 내용이 있습니다", "You have unsaved changes"),
      body: h("p", {}, L(`‘${this.editor.name}’의 바뀐 내용을 버리고 계속할까요?`, `Discard the changes to “${this.editor.name}” and continue?`)),
      ok: L("버리고 계속", "Discard"),
      danger: true,
    }));
  }

  /** Reads a document without showing it, and asks for its password if there is one. */
  private async load(bytes: Uint8Array, name: string, kind: Kind): Promise<{ raw: HwpDocument; password?: string; lost?: number } | null> {
    if (isOther(kind)) {
      const { buildInSteps } = await import("../convert/build.ts");
      if (isSheet(kind)) this.progress(null);
      const model = await readForeign(bytes, kind, name, null);
      if (!model) return null;
      let stopped = false;
      return buildInSteps(model, baseName(name), (part) => this.progress(part, L(`문서를 바꾸는 중 ${Math.floor(part * 100)}%`, `Converting the document, ${Math.floor(part * 100)}%`), () => { stopped = true; }), () => stopped);
    }
    let password: string | undefined;
    for (;;) {
      try {
        const raw = kind === "pdf"
          ? HwpDocument.importPdf(bytes, { layout: "editable", resourceProfile: "standard", ...(password ? { password } : {}) })
          : password === undefined ? new HwpDocument(bytes) : HwpDocument.openWithPassword(bytes, password);
        return { raw, password };
      } catch (error) {
        if (!needsPassword(error) && !wrongPassword(error)) throw error;
        this.progress(null);
        password = await askPassword(name, wrongPassword(error));
        if (password === undefined) return null;
      }
    }
  }

  /** The content of another document, for comparing. */
  async readOther(file: File): Promise<Model | null> {
    const bytes = await unprotected(new Uint8Array(await file.arrayBuffer()), file.name, this.progress);
    if (!bytes) return null;
    const kind = kindOf(bytes, file.name);
    if (!kind) throw new Error(L("열 수 없는 형식입니다", "This format cannot be opened"));
    const loaded = await this.load(bytes, file.name, kind);
    if (!loaded) return null;
    try { return readModel(loaded.raw.exportHwpx()); } finally { loaded.raw.free(); }
  }
  /** Another document to put into this one: as it is, or its content if it comes from another format. The caller frees `raw`. */
  async readPart(file: File, room: number): Promise<{ raw?: HwpDocument; model?: Model } | null> {
    const bytes = await unprotected(new Uint8Array(await file.arrayBuffer()), file.name, this.progress);
    if (!bytes) return null;
    const kind = kindOf(bytes, file.name);
    if (!kind) throw new Error(this.refusal(bytes));
    if (isOther(kind)) {
      if (isSheet(kind)) this.progress(null);
      const model = await readForeign(bytes, kind, file.name, room);
      return model && { model };
    }
    const loaded = await this.load(bytes, file.name, kind);
    return loaded && { raw: loaded.raw };
  }

  private refusal(bytes: Uint8Array): string {
    const old = wordFile(bytes);
    return old === "old" ? L("옛 워드 형식(DOC)은 열 수 없습니다. 워드에서 DOCX로 저장한 뒤 열어 주세요.", "The old Word format (DOC) cannot be opened. Save it as DOCX in Word first.")
      : L("열 수 없는 파일입니다. HWP, HWPX, HML, DOCX, XLSX, XLS, CSV, PDF, 마크다운, 텍스트 파일을 열 수 있습니다.", "This file cannot be opened. HWP, HWPX, HML, DOCX, XLSX, XLS, CSV, PDF, Markdown and text files can.");
  }
  async open(bytes: Uint8Array, name: string, handle: FileSystemFileHandle | null = null, dirty = false, format?: "hwp" | "hwpx", newPassword?: string): Promise<boolean> {
    // The document must not go away under a change that is still running.
    if (this.editor.working) return false;
    let free: Uint8Array | null;
    try { free = await unprotected(bytes, name, this.progress); } catch (error) { console.error(error); this.progress(null); toast(message(error), { kind: "error" }); return false; }
    if (!free) return false;
    const opened = free !== bytes;
    bytes = free;
    const kind = kindOf(bytes, name);
    if (!kind) { toast(this.refusal(bytes), { kind: "error" }); return false; }
    try {
      this.progress(0);
      await startEngine((part) => this.progress(part));
      this.progress(1, L("문서를 여는 중", "Opening the document"));
      await new Promise((resolve) => setTimeout(resolve, 30));
      const loaded = await this.load(bytes, name, kind);
      if (!loaded) { this.progress(null); return false; }
      const { raw, password, lost } = loaded, foreign = FOREIGN.includes(kind);
      if (!raw.pageCount()) throw new Error(L("쪽이 없는 문서입니다", "The document has no pages"));
      // Only documents that were locked for distribution are converted by this.
      const locked = kind === "hwp" && (JSON.parse(raw.convertToEditable()) as { converted?: boolean }).converted === true;
      this.editor.open(raw, foreign ? baseName(name) : name, { handle: kind === "hwp" || kind === "hwpx" ? handle : null, format: format ?? (kind === "hwp" ? "hwp" : "hwpx"), password: foreign ? undefined : newPassword ?? password, dirty: dirty || foreign });
      this.editor.readOnly = locked;
      this.source = handle;
      this.onOpened();
      this.progress(null);
      if (locked) toast(L("배포용 문서라서 읽기만 할 수 있습니다.", "This document was locked by its author, so it is read-only."), { time: 9000 });
      if (kind === "pdf") toast(L("PDF를 한글 문서로 바꿨습니다. 글꼴과 배치가 조금 다를 수 있습니다.", "The PDF was converted. Fonts and layout may differ a little."), { time: 9000 });
      else if (foreign) {
        toast((isSheet(kind) ? L("표를 새 한글 문서에 넣었습니다. 저장하면 HWPX 파일이 됩니다.", "The table is in a new document. Saving makes an HWPX file.") : kind === "docx" ? L("워드 문서를 한글 문서로 바꿨습니다. 글꼴과 배치가 조금 다를 수 있습니다.", "The Word document was converted. Fonts and layout may differ a little.") : L("한글 문서로 바꿨습니다. 저장하면 HWPX 파일이 됩니다.", "Converted. Saving makes an HWPX file."))
          + (lost ? L(` 옮기지 못한 그림이나 개체가 ${lost}개 있습니다.`, ` ${lost} picture(s) or object(s) could not be converted.`) : "")
          + (opened ? L(" 원래 암호는 새 문서에 옮겨지지 않습니다.", " The password is not taken over.") : ""), { time: 9000 });
      }
      if (!foreign && password === undefined && !dirty) void this.addRecent(bytes);
      return true;
    } catch (error) {
      console.error(error);
      this.progress(null);
      toast(L("문서를 열지 못했습니다. ", "The document could not be opened. ") + message(error), { kind: "error" });
      return false;
    }
  }

  /** Continues unsaved work, and asks for the password of the document if it had one. */
  async openDraft(draft: Draft): Promise<boolean> {
    let { bytes } = draft, password: string | undefined;
    const name = draft.name || L("제목 없음.hwpx", "Untitled.hwpx");
    if (draft.lock) {
      for (let wrong = false; ; wrong = true) {
        password = await askPassword(name, wrong);
        if (password === undefined) return false;
        const open = await unlock(draft.bytes, draft.lock, password);
        if (open) { bytes = open; break; }
      }
    }
    if (!(await this.open(bytes, name, draft.handle, true, draft.format, password))) return false;
    // It is still not saved, so the old draft goes only when there is a new one.
    if (await this.keepDraft()) void dropDraft(draft.id);
    return true;
  }

  async openFile(file: File, handle: FileSystemFileHandle | null = null) {
    if (!(await this.mayLeave())) return false;
    return this.open(new Uint8Array(await file.arrayBuffer()), file.name, handle);
  }

  async pick() {
    if (window.showOpenFilePicker) {
      try {
        const [handle] = await window.showOpenFilePicker({ types: [{ description: L("한글, 워드, 엑셀, PDF, 텍스트", "Hangul, Word, Excel, PDF, text"), accept: { "application/x-hwp": [".hwp", ".hwpx", ".hml", ".hwt", ".hwtx"], "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"], "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx", ".xlsm"], "application/vnd.ms-excel": [".xls", ".xlsb"], "text/csv": [".csv", ".tsv"], "application/pdf": [".pdf"], "text/plain": [".md", ".markdown", ".txt"] } }] });
        return void (await this.openFile(await handle.getFile(), handle));
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
      }
    }
    const input = h("input", { type: "file", accept: ACCEPT, onchange: () => { if (input.files?.[0]) void this.openFile(input.files[0]); } });
    input.click();
  }

  export(format: "hwp" | "hwpx", password = this.editor.password): Uint8Array {
    this.editor.settle();
    const { bytes, losses } = writeDocument(this.editor.doc.raw, format, password, password ? null : this.firstPage());
    if (losses) toast(L(`이 형식이 담지 못하는 내용이 ${losses}개 있습니다. 원본을 함께 보관하세요.`, `${losses} item(s) cannot be stored in this format. Keep the original as well.`), { kind: "error" });
    return bytes;
  }

  private firstPage(): Uint8Array | null {
    try {
      const { doc } = this.editor;
      const canvas = document.createElement("canvas");
      doc.raw.renderPageToCanvas(0, canvas, 180 / doc.pages()[0].width);
      return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
    } catch { return null; }
  }

  /** Writes to the opened file if possible, and downloads it otherwise. */
  save(as?: "hwp" | "hwpx"): Promise<boolean> { return (this.saving ??= this.write(as).finally(() => (this.saving = null))); }
  private saving: Promise<boolean> | null = null;
  private async write(as?: "hwp" | "hwpx"): Promise<boolean> {
    const { editor } = this;
    if (this.editor.readOnly) {
      toast(L("배포용 문서는 저장할 수 없습니다.", "Locked documents cannot be saved."), { kind: "error" });
      return false;
    }
    const format = as ?? editor.format;
    try {
      const bytes = this.export(format);
      const name = `${baseName(editor.name) || L("제목 없음", "Untitled")}.${format}`;
      let handle = as ? null : editor.handle;
      if (handle?.requestPermission && (await handle.requestPermission({ mode: "readwrite" })) !== "granted") handle = null;
      if (!handle && window.showSaveFilePicker) {
        try {
          handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: format.toUpperCase(), accept: { [format === "hwp" ? "application/x-hwp" : "application/hwp+zip"]: [`.${format}`] } }] });
        } catch (error) {
          if ((error as Error).name === "AbortError") return false;
        }
      }
      if (handle) {
        const file = await handle.createWritable();
        await file.write(bytes as BufferSource);
        await file.close();
        editor.handle = this.source = handle;
        editor.name = handle.name;
      } else {
        download(bytes as BlobPart, name, "application/octet-stream");
        editor.name = name;
      }
      editor.format = format;
      editor.dirty = false;
      void dropDraft();
      if (editor.password) void forget(editor.name).catch(() => {});
      else void this.addRecent(bytes);
      editor.emit("saved");
      toast(handle ? L("저장했습니다", "Saved") : L("다운로드 폴더에 저장했습니다", "Saved to your downloads"), { time: 2500 });
      return true;
    } catch (error) {
      console.error(error);
      toast(L("저장하지 못했습니다. ", "Could not save. ") + message(error), { kind: "error" });
      return false;
    }
  }

  private drafts = 0;
  /** Returns whether the work is kept now. Protected documents are not kept in readable form. */
  async keepDraft(): Promise<boolean> {
    const { editor } = this;
    if (!editor.ready || !editor.dirty || editor.isComposing || editor.readOnly || editor.working) return false;
    const { doc, password, name, format, handle } = editor, turn = ++this.drafts;
    try {
      const plain = doc.raw.exportHwpx();
      const kept = password ? await lock(plain, password) : { bytes: plain };
      // Meanwhile it may have been saved, closed or given another password.
      if (turn !== this.drafts || editor.doc !== doc || editor.password !== password || !editor.dirty) return false;
      await saveDraft({ name, time: Date.now(), format, handle, ...kept });
      return true;
    } catch (error) {
      console.warn(error);
      // An older draft may be from before the document had a password.
      if (password) void dropDraft();
      return false;
    }
  }

  private async addRecent(bytes: Uint8Array) {
    const { name, handle, doc } = this.editor;
    const canvas = document.createElement("canvas");
    let thumb = "";
    try {
      await new Promise((resolve) => setTimeout(resolve, 900));
      if (this.editor.doc !== doc || this.editor.password) return;
      const { width } = doc.pages()[0];
      doc.raw.renderPageToCanvas(0, canvas, 240 / width);
      thumb = canvas.toDataURL("image/webp", 0.8);
    } catch { /* Without a picture then. */ }
    // Without a handle, the file itself is kept, up to a size that does not fill the browser's storage.
    await remember({ name, time: Date.now(), handle, thumb, bytes: !handle && bytes.length < 5_000_000 ? bytes : undefined });
  }
}
