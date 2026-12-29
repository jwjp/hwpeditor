import type { Editor } from "../editor/editor.ts";
import type { PageView } from "../editor/view.ts";
import { done } from "../engine/doc.ts";
import type { Field, Hit, Memo, Pos } from "../engine/types.ts";
import { L } from "../i18n.ts";
import { baseName } from "../io/files.ts";
import { mergeDocuments, parseRows } from "../io/merge.ts";
import { debounce, download, h } from "../util.ts";
import * as dialogs from "./dialogs.ts";
import { icon, type IconName } from "./icons.ts";
import { check, confirm, dialog, field, home, textInput, toast } from "./kit.ts";

export const PANELS: [string, string, IconName][] = [
  ["pages", L("쪽", "Pages"), "grid"], ["outline", L("개요", "Outline"), "outline"], ["find", L("찾기", "Find"), "search"],
  ["form", L("양식", "Form"), "field"], ["memos", L("메모", "Notes"), "memo"], ["bookmarks", L("책갈피", "Bookmarks"), "bookmark"],
];
const empty = (text: string, hint: string, ...more: Node[]) => h("div", { class: "empty" }, h("p", {}, text), h("small", {}, hint), ...more);

export class Panels {
  readonly element = h("aside", { class: "panel", hidden: true });
  readonly rail: HTMLElement;
  current: string | null = null;
  private body = h("div", { class: "panel-body" });
  private editor: Editor;
  private view: PageView;
  private query = "";
  private replacement = "";
  private matchCase = false;
  private hits: Hit[] = [];
  private hit = -1;
  private drawn = new Map<number, number>();
  private seen: IntersectionObserver;

  constructor(editor: Editor, view: PageView) {
    this.editor = editor;
    this.view = view;
    this.rail = h("nav", { class: "rail", "aria-label": L("창", "Panels") }, ...PANELS.map(([name, label, face]) =>
      h("button", { type: "button", "data-panel": name, "aria-pressed": "false", onclick: () => this.show(this.current === name ? null : name) }, icon(face), h("span", {}, label))));
    this.seen = new IntersectionObserver((entries) => entries.forEach(({ isIntersecting, target }) => {
      target.toggleAttribute("data-near", isIntersecting);
      if (isIntersecting) this.thumb(target as HTMLElement);
    }), { rootMargin: "300px" });
    const refresh = debounce(400, () => this.refresh());
    editor.on("content", refresh);
    editor.on("document", () => { this.clearSearch(); this.drawn.clear(); if (this.current) this.show(this.current); });
  }

  show(name: string | null) {
    if (this.current === "find" && name !== "find") this.clearSearch();
    this.current = name;
    this.element.hidden = !name;
    this.rail.querySelectorAll<HTMLElement>("button").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.panel === name)));
    if (!name || !this.editor.ready) return;
    const label = PANELS.find(([key]) => key === name)?.[1] ?? "";
    this.body = h("div", { class: `panel-body ${name}` });
    this.element.setAttribute("aria-label", label);
    this.element.replaceChildren(h("header", {}, h("h2", {}, label), h("button", { type: "button", class: "round", "aria-label": L("창 닫기", "Close panel"), onclick: () => { this.show(null); home.focus(); } }, icon("close", 16))), this.body);
    this.build();
  }
  private refresh() {
    if (!this.current || !this.editor.ready) return;
    if (this.current === "find") {
      // Positions move with every change; the search is only repeated when asked for.
      if (this.hits.length) this.search(false);
      return;
    }
    if (this.body.contains(document.activeElement) && document.activeElement!.matches("input, textarea")) return;
    this.build();
  }
  private build() {
    const make = { pages: () => this.pages(), outline: () => this.outline(), find: () => this.find(), form: () => this.form(), memos: () => this.memos(), bookmarks: () => this.bookmarks() }[this.current!];
    const top = this.body.scrollTop;
    try { make?.(); } catch (error) { console.warn(error); }
    this.body.scrollTop = top;
  }
  private go(pos: Pos | null, page?: number) {
    if (pos) {
      this.editor.select(pos);
      this.view.reveal(this.editor.caretRect, false);
    } else if (page !== undefined) this.view.goToPage(page);
    this.view.focus();
  }

  // Pages

  private pages() {
    const infos = this.editor.doc.pages();
    const old = [...this.body.children] as HTMLElement[];
    if (old.length === infos.length) {
      old.forEach((element) => { if (element.hasAttribute("data-near")) this.thumb(element); });
      return this.mark();
    }
    this.seen.disconnect();
    this.drawn.clear();
    this.body.replaceChildren(...infos.map((info, index) => {
      const element = h("button", { type: "button", class: "thumb", "data-index": index, "aria-label": L(`${index + 1}쪽으로 가기`, `Go to page ${index + 1}`), onclick: () => this.view.goToPage(index) },
        h("canvas", { style: { aspectRatio: `${info.width} / ${info.height}` } }), h("span", {}, String(index + 1)));
      this.seen.observe(element);
      return element;
    }));
    this.mark();
  }
  mark() {
    if (this.current !== "pages") return;
    this.body.querySelectorAll<HTMLElement>(".thumb").forEach((element, index) => {
      if (element.classList.toggle("on", index === this.view.page)) element.scrollIntoView({ block: "nearest" });
    });
  }
  private thumb(element: HTMLElement) {
    const index = Number(element.dataset.index);
    if (this.drawn.get(index) === this.editor.version) return;
    const info = this.editor.doc.pages()[index];
    if (!info) return;
    try {
      this.editor.doc.raw.renderPageToCanvas(index, element.querySelector("canvas")!, (150 / info.width) * Math.min(devicePixelRatio, 2));
      this.drawn.set(index, this.editor.version);
    } catch (error) { console.warn(error); }
  }

  // Outline

  private outline() {
    const { outline } = JSON.parse(this.editor.doc.raw.getOutlineNavigation()) as { outline: { level: number; number: string; title: string; page: number; section: number; paragraph: number }[] };
    this.body.replaceChildren(...(outline.length
      ? outline.map((item) => h("button", { type: "button", class: "item", style: { paddingLeft: `${8 + (item.level - 1) * 14}px` }, onclick: () => this.go({ ctx: { t: "body", sec: item.section }, p: item.paragraph, o: 0 }) }, h("b", {}, item.number), h("span", {}, item.title || L("(빈 제목)", "(empty)")), h("small", {}, String(item.page))))
      : [empty(L("개요가 없습니다", "No outline yet"), L("도구 모음의 스타일에서 ‘개요 1’ 같은 스타일을 고르면 여기에 제목이 모입니다.", "Choose styles such as “Outline 1” in the toolbar, and the headings appear here."))]));
  }

  // Find and replace

  private count = h("p", { class: "hint", role: "status" });
  private list = h("div", { class: "hits" });
  private find() {
    if (this.body.childElementCount) return;
    if (!this.editor.collapsed) {
      const text = this.editor.doc.textOf(this.editor.range);
      if (text && !text.includes("\n") && text.length < 80) this.query = text;
    }
    const later = debounce(180, () => this.search(true));
    const query = textInput(this.query, { type: "search", placeholder: L("찾을 말", "Find"), "aria-label": L("찾을 말", "Find"), oninput: () => { this.query = query.value; later(); }, onkeydown: (event: KeyboardEvent) => {
      if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); this.step(event.shiftKey ? -1 : 1); }
      if (event.key === "Escape") { this.show(null); home.focus(); }
    } });
    const replacement = textInput(this.replacement, { placeholder: L("바꿀 말", "Replace with"), "aria-label": L("바꿀 말", "Replace with"), oninput: () => (this.replacement = replacement.value) });
    const button = (label: string, run: () => void, face?: IconName) => h("button", { type: "button", class: "button small", "aria-label": label, title: label, onclick: run }, face ? icon(face, 16) : label);
    this.body.replaceChildren(
      h("div", { class: "find-form" }, h("div", { class: "row tight" }, query, button(L("이전", "Previous"), () => this.step(-1), "up"), button(L("다음", "Next"), () => this.step(1), "down")),
        replacement, check(L("대소문자 구분", "Match case"), this.matchCase, (on) => { this.matchCase = on; this.search(true); }),
        h("div", { class: "row tight" }, button(L("바꾸기", "Replace"), () => this.replace()), button(L("모두 바꾸기", "Replace all"), () => this.replaceAll()))),
      this.count, this.list);
    query.focus();
    query.select();
    this.search(!!this.query);
  }
  private clearSearch() {
    this.hits = [];
    this.hit = -1;
    this.view.marks = [];
    this.view.schedule();
  }
  private search(jump: boolean) {
    const { doc } = this.editor;
    this.editor.settle();
    this.hits = this.query ? doc.find(this.query, this.matchCase) : [];
    if (jump) this.hit = this.hits.length ? 0 : -1;
    else this.hit = Math.min(this.hit, this.hits.length - 1);
    this.count.textContent = !this.query ? "" : this.hits.length ? L(`${this.hits.length}곳에서 찾았습니다`, `${this.hits.length} found`) : L("찾는 말이 없습니다", "Nothing found");
    this.list.replaceChildren(...this.hits.slice(0, 200).map((hit, index) => {
      const pos = doc.posOfFound(hit);
      const chars = doc.chars(pos.ctx, pos.p);
      return h("button", { type: "button", class: "item hit", onclick: () => { this.hit = index; this.showHit(); } },
        h("span", {}, (pos.o > 14 ? "…" : "") + chars.slice(Math.max(0, pos.o - 14), pos.o).join(""), h("mark", {}, chars.slice(pos.o, pos.o + hit.length).join("")), chars.slice(pos.o + hit.length, pos.o + hit.length + 30).join("")));
    }));
    if (jump && this.hits.length) this.showHit();
    else this.paint();
  }
  private paint() {
    const { doc } = this.editor;
    this.view.marks = this.hits.slice(0, 300).map((hit, index) => {
      const { ctx, p, o } = doc.posOfFound(hit);
      let rects: ReturnType<typeof doc.selectionRects> = [];
      try { rects = doc.selectionRects({ ctx, a: { p, o }, b: { p, o: o + hit.length } }, 0); } catch { /* Not on a page. */ }
      return { rects, current: index === this.hit };
    });
    this.view.schedule();
    this.list.querySelectorAll(".hit").forEach((element, index) => element.classList.toggle("on", index === this.hit));
  }
  private step(delta: number) {
    if (!this.hits.length) return this.search(true);
    this.hit = (this.hit + delta + this.hits.length) % this.hits.length;
    this.showHit();
  }
  private showHit() {
    const hit = this.hits[this.hit];
    if (!hit) return;
    const pos = this.editor.doc.posOfFound(hit);
    this.editor.select({ ...pos, o: pos.o + hit.length }, pos);
    this.view.reveal(this.editor.caretRect, false);
    this.paint();
    this.list.children[this.hit]?.scrollIntoView({ block: "nearest" });
  }
  private replace() {
    const hit = this.hits[this.hit];
    if (!hit) return this.search(true);
    const { doc } = this.editor;
    const { ctx, p, o } = doc.posOfFound(hit);
    this.editor.change(L("바꾸기", "Replace"), () => {
      // Written first, so that the new text gets the look of the old one.
      if (this.replacement) doc.insert({ ctx, p, o: o + hit.length }, this.replacement);
      doc.remove({ ctx, a: { p, o }, b: { p, o: o + hit.length } });
    });
    this.search(false);
    if (this.hit < 0 && this.hits.length) this.hit = 0;
    this.showHit();
  }
  private replaceAll() {
    if (!this.query) return;
    const result = this.editor.change(L("모두 바꾸기", "Replace all"), () => done(this.editor.doc.raw.replaceAll(this.query, this.replacement, this.matchCase)) as { count?: number });
    this.search(false);
    if (result) toast(L(`${result.count ?? 0}곳을 바꿨습니다`, `${result.count ?? 0} replaced`), { action: [L("되돌리기", "Undo"), () => this.editor.undo()] });
  }

  // Form fields

  private form() {
    const fields = this.editor.doc.fields().filter(({ fieldType, cellField }) => cellField || /click/i.test(fieldType));
    const add = h("button", { type: "button", class: "button", onclick: () => void dialogs.insertField(this.editor) }, icon("plus", 16), L("누름틀 넣기", "Add a field"));
    if (!fields.length) return this.body.replaceChildren(empty(L("채울 칸이 없습니다", "No fields to fill in"), L("누름틀을 넣거나 표 셀에 필드 이름을 정하면, 여기에서 한 번에 채울 수 있습니다.", "Add form fields or name table cells, and fill them all in here."), add));
    const set = (one: Field, value: string) => this.editor.change(L("양식 채우기", "Fill in form"), () => done(one.cellField || !one.fieldId ? this.editor.doc.raw.setFieldValueByName(one.name, value) : this.editor.doc.raw.setFieldValue(one.fieldId, value)));
    this.body.replaceChildren(...fields.map((one) => field(one.name || one.guide || L("이름 없음", "Unnamed"), textInput(one.value, { placeholder: one.guide, onchange: (event: Event) => set(one, (event.target as HTMLInputElement).value), onfocus: () => {
      const pos = this.editor.doc.posOfField(one);
      this.editor.select(pos);
      this.view.reveal(this.editor.caretRect, false);
    } }))),
    h("div", { class: "actions" }, add, h("button", { type: "button", class: "button primary", onclick: () => void this.merge(fields) }, icon("grid", 16), L("여러 벌 만들기", "Make many copies"))));
  }
  private async merge(fields: Field[]) {
    const names = [...new Set(fields.map(({ name, guide }) => name || guide).filter(Boolean))];
    const data = h("textarea", { rows: 8, required: true, spellcheck: false, value: `${names.join("\t")}\n` });
    const rows = await dialog({
      title: L("표 데이터로 여러 벌 만들기", "Make one document per row"), wide: true, ok: L("만들기", "Create"),
      body: h("div", {}, h("p", {}, L("엑셀에서 복사한 표나 CSV를 붙여 넣으세요. 첫 줄은 필드 이름이고, 그 아래 한 줄마다 문서가 하나씩 만들어집니다.", "Paste a table from a spreadsheet, or CSV. The first row holds the field names; every row below makes one document.")), h("div", { class: "chips" }, ...names.map((name) => h("span", {}, name))), data),
      read: () => {
        const parsed = parseRows(data.value);
        const known = parsed[0]?.filter((name) => names.includes(name.trim())) ?? [];
        if (parsed.length > 1 && known.length) return parsed;
        toast(parsed.length < 2 ? L("데이터 줄이 없습니다", "There are no rows of data") : L("첫 줄에 이 문서의 필드 이름이 없습니다", "The first row has no field name of this document"), { kind: "error" });
        return undefined;
      },
    });
    if (!rows) return;
    try {
      const base = baseName(this.editor.name) || L("문서", "Document");
      download(mergeDocuments(this.editor, rows, base) as BlobPart, `${base}.zip`, "application/zip");
      toast(L(`문서 ${rows.length - 1}개를 ZIP으로 저장했습니다`, `${rows.length - 1} documents saved as a ZIP file`));
    } catch (error) { this.editor.onError(error); }
  }

  // Memos and bookmarks

  private memos() {
    const memos = this.editor.doc.memos();
    const add = h("button", { type: "button", class: "button", onclick: () => void dialogs.insertMemo(this.editor) }, icon("plus", 16), L("메모 달기", "Add a note"));
    if (!memos.length) return this.body.replaceChildren(empty(L("메모가 없습니다", "No notes"), L("글을 고르고 메모를 달면 여기에 모입니다.", "Select text and add a note to see it here."), add));
    const run = (label: string, action: () => string) => { this.editor.change(label, () => done(action())); this.memos(); };
    const { raw } = this.editor.doc;
    const card = (memo: Memo) => h("article", { class: memo.parentId ? "memo reply" : "memo" },
      h("header", {}, h("b", {}, memo.author || L("이름 없음", "Unknown")), h("time", {}, memo.date?.slice(0, 10) ?? "")),
      h("p", { onclick: () => this.go(memo.path ? null : { ctx: { t: "body", sec: memo.sectionIndex }, p: memo.paraIndex, o: this.editor.doc.fromText({ t: "body", sec: memo.sectionIndex }, memo.paraIndex, memo.startCharIdx) }, memo.page) }, memo.text),
      memo.editable && h("footer", {},
        h("button", { type: "button", class: "text", onclick: () => void this.askText(L("메모 고치기", "Edit note"), memo.text).then((text) => text !== undefined && run(L("메모", "Note"), () => raw.setMemoText(memo.id, text))) }, L("고치기", "Edit")),
        !memo.parentId && h("button", { type: "button", class: "text", onclick: () => void this.askText(L("답글", "Reply"), "").then((text) => text && run(L("메모", "Note"), () => raw.insertMemoReply(memo.id, JSON.stringify({ author: localStorage.getItem("hanpen-author") || L("나", "Me"), text })))) }, L("답글", "Reply")),
        h("button", { type: "button", class: "text danger", onclick: () => run(L("메모 지우기", "Delete note"), () => raw.removeMemo(memo.id)) }, L("지우기", "Delete"))));
    this.body.replaceChildren(...memos.map(card), h("div", { class: "actions" }, add));
  }
  private async askText(title: string, value: string) {
    const text = h("textarea", { rows: 4, value, required: true });
    return dialog({ title, body: h("div", {}, text), read: () => text.value });
  }
  private bookmarks() {
    const bookmarks = this.editor.doc.bookmarks();
    const add = h("button", { type: "button", class: "button", onclick: () => void dialogs.insertBookmark(this.editor) }, icon("plus", 16), L("책갈피 넣기", "Add a bookmark"));
    if (!bookmarks.length) return this.body.replaceChildren(empty(L("책갈피가 없습니다", "No bookmarks"), L("자주 찾는 곳에 책갈피를 넣으면 바로 갈 수 있습니다.", "Bookmark places you return to often."), add));
    this.body.replaceChildren(...bookmarks.map((one) => h("div", { class: "item-row" },
      h("button", { type: "button", class: "item", onclick: () => { const ctx = { t: "body", sec: one.sec } as const; this.go({ ctx, p: one.para, o: this.editor.doc.fromText(ctx, one.para, one.charPos) }); } }, icon("bookmark", 16), h("span", {}, one.name)),
      h("button", { type: "button", class: "round", "aria-label": L(`‘${one.name}’ 지우기`, `Delete “${one.name}”`), onclick: () => void confirm(L("책갈피 지우기", "Delete bookmark"), L(`‘${one.name}’을 지울까요?`, `Delete “${one.name}”?`), L("지우기", "Delete"), true).then((yes) => { if (yes) { this.editor.change(L("책갈피 지우기", "Delete bookmark"), () => done(this.editor.doc.raw.deleteBookmark(one.sec, one.para, one.ctrlIdx))); this.bookmarks(); } }) }, icon("trash", 16)))),
    h("div", { class: "actions" }, add));
  }
}
