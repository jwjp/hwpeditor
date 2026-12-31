import type { Editor } from "../editor/editor.ts";
import type { PageView } from "../editor/view.ts";
import { done } from "../engine/doc.ts";
import type { Field, Hit, Memo, Pos } from "../engine/types.ts";
import { linesOf, readModel } from "../convert/model.ts";
import { josa, L } from "../i18n.ts";
import { baseName, kindOf, SHEETS, unprotected, type Files } from "../io/files.ts";
import { mergeDocuments, parseRows, writeRows } from "../io/merge.ts";
import { findDoubts, ownWords, setOwnWords, suggest, wordsOf } from "../spell/spell.ts";
import { debounce, download, h } from "../util.ts";
import * as dialogs from "./dialogs.ts";
import { icon, type IconName } from "./icons.ts";
import { check, confirm, dialog, field, home, textInput, toast } from "./kit.ts";

export const PANELS: [string, string, IconName][] = [
  ["pages", L("쪽", "Pages"), "grid"], ["outline", L("개요", "Outline"), "outline"], ["find", L("찾기", "Find"), "search"],
  ["spell", L("맞춤법", "Spelling"), "spell"], ["form", L("양식", "Form"), "field"], ["memos", L("메모", "Notes"), "memo"], ["bookmarks", L("책갈피", "Bookmarks"), "bookmark"],
];
const empty = (text: string, hint: string, ...more: Node[]) => h("div", { class: "empty" }, h("p", {}, text), h("small", {}, hint), ...more);

export class Panels {
  readonly element = h("aside", { class: "panel", hidden: true });
  readonly rail: HTMLElement;
  current: string | null = null;
  progress: Files["progress"] = () => {};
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
    // Spelling is only checked when asked for.
    if (!this.current || !this.editor.ready || this.current === "spell") return;
    if (this.current === "find") {
      // Positions move with every change; the search is only repeated when asked for.
      if (this.hits.length) this.search(false);
      return;
    }
    if (this.body.contains(document.activeElement) && document.activeElement!.matches("input, textarea")) return;
    this.build();
  }
  private build() {
    const make = { pages: () => this.pages(), outline: () => this.outline(), find: () => this.find(), spell: () => void this.spell(), form: () => this.form(), memos: () => this.memos(), bookmarks: () => this.bookmarks() }[this.current!];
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
    const outline = this.editor.doc.outline();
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
  /** Looks for text from elsewhere, in the find panel. */
  lookFor(text: string) { this.editor.select(this.editor.caret); this.query = [...text].slice(0, 60).join(""); this.show("find"); }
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

  // Spelling

  private checks = 0;
  private async spell() {
    const { doc } = this.editor;
    const turn = ++this.checks;
    const isOld = () => turn !== this.checks || this.current !== "spell" || this.editor.doc !== doc;
    const status = h("p", { class: "hint", role: "status" }, L("맞춤법을 살펴보는 중입니다. 처음에는 사전(약 0.9MB)을 받습니다.", "Checking. The first time, the dictionary (about 0.9 MB) is downloaded."));
    this.body.replaceChildren(status);
    try {
      this.editor.settle();
      const all = linesOf(readModel(doc.raw.exportHwpx())).flatMap(wordsOf);
      const counts = new Map<string, number>();
      for (const word of all) counts.set(word, (counts.get(word) ?? 0) + 1);
      const own = new Set(ownWords());
      const doubts = await findDoubts([...counts.keys()].filter((word) => !own.has(word)));
      if (isOld()) return;
      const sure = doubts.filter((one) => one.sure), unsure = doubts.filter((one) => !one.sure);
      const list = h("div", {});
      const tell = () => {
        const left = list.querySelectorAll(".doubt").length;
        status.textContent = left ? L(`살펴볼 낱말 ${left}개`, `${left} word(s) to look at`) : L("고칠 곳을 찾지 못했습니다", "Nothing to correct was found");
        list.querySelectorAll("section").forEach((section) => { if (!section.querySelector(".doubt")) section.remove(); });
      };
      const group = (title: string, hint: string, items: typeof doubts) => items.length ? h("section", { class: "doubts" }, h("h3", {}, title), h("p", { class: "hint" }, hint), ...items.slice(0, 300).map(({ word, sure: right }) => this.doubt(word, right, counts.get(word)!, tell))) : null;
      list.append(...[group(L("자주 틀리는 말", "Common mistakes"), L("거의 틀림없이 고쳐야 하는 말입니다.", "These are almost certainly wrong."), sure), group(L("사전에 없는 말", "Not in the dictionary"), L("이름이나 전문 용어처럼 맞는 말도 나옵니다.", "Names and technical terms appear here too."), unsure)].filter((one) => one !== null));
      this.body.replaceChildren(status, list, h("p", { class: "hint" }, L("낱말만 봅니다. 띄어쓰기와 문맥에 맞지 않는 말은 찾지 못합니다. 글은 이 기기 밖으로 나가지 않습니다.", "Only words are checked, not spacing or meaning. The text stays on this device.")),
        h("div", { class: "actions" }, h("button", { type: "button", class: "button", onclick: () => void this.spell() }, L("다시 검사", "Check again")), own.size > 0 && h("button", { type: "button", class: "button", onclick: () => void this.editOwn() }, L("내 낱말", "My words"))));
      tell();
    } catch (error) {
      if (isOld()) return;
      console.warn(error);
      this.body.replaceChildren(empty(L("맞춤법 검사를 시작하지 못했습니다", "Spelling could not be checked"), L("인터넷 연결을 확인하고 다시 해 보세요.", "Check your connection and try again."), h("button", { type: "button", class: "button", onclick: () => void this.spell() }, L("다시 검사", "Check again"))));
    }
  }
  /** Where a word stands by itself, not as a part of a longer one. */
  private placesOf(word: string): Pos[] {
    const { doc } = this.editor;
    this.editor.settle();
    return doc.find(word, true).flatMap((hit) => {
      const pos = doc.posOfFound(hit);
      const chars = doc.chars(pos.ctx, pos.p);
      const inWord = (char = "") => /[가-힣]/.test(char);
      return inWord(chars[pos.o - 1]) || inWord(chars[pos.o + hit.length]) ? [] : [pos];
    });
  }
  private doubt(word: string, sure: string | null, count: number, tell: () => void): HTMLElement {
    let at = -1;
    const size = [...word].length;
    const chips = h("div", { class: "chips" });
    const leave = () => { card.remove(); tell(); };
    const fix = (right: string) => {
      if (this.editor.readOnly) return this.editor.onReadOnly();
      const places = this.placesOf(word);
      this.editor.change(L("맞춤법 고치기", "Correct spelling"), () => {
        for (const { ctx, p, o } of places.reverse()) {
          doc().insert({ ctx, p, o: o + size }, right);
          doc().remove({ ctx, a: { p, o }, b: { p, o: o + size } });
        }
      });
      leave();
      toast(L(`${josa(word, "을", "를")} ${josa(right, "으로", "로")} ${places.length}곳 바꿨습니다`, `“${word}” replaced with “${right}” in ${places.length} place(s)`), { action: [L("되돌리기", "Undo"), () => this.editor.undo()] });
    };
    const doc = () => this.editor.doc;
    const offer = (words: string[]) => chips.replaceChildren(...words.map((one) => h("button", { type: "button", "aria-label": L(`${josa(one, "으로", "로")} 바꾸기`, `Replace with “${one}”`), onclick: () => fix(one) }, one)));
    const show = () => {
      const places = this.placesOf(word);
      if (!places.length) return;
      at = (at + 1) % places.length;
      const pos = places[at];
      this.editor.select({ ...pos, o: pos.o + size }, pos);
      this.view.reveal(this.editor.caretRect, false);
      if (!sure && !chips.childElementCount) {
        chips.replaceChildren(h("small", {}, L("비슷한 말을 찾는 중", "Looking for similar words")));
        void suggest(word).then((words) => (words.length ? offer(words) : chips.replaceChildren(h("small", {}, L("비슷한 말이 없습니다", "No similar words"))))).catch(() => chips.replaceChildren());
      }
    };
    if (sure) offer([sure]);
    const card = h("article", { class: "doubt" },
      h("div", { class: "item-row" }, h("button", { type: "button", class: "item", onclick: show }, h("span", {}, word), count > 1 && h("small", {}, L(`${count}곳`, `${count}×`))),
        h("button", { type: "button", class: "round", title: L("맞는 말로 기억하기", "Remember as correct"), "aria-label": L(`${josa(word, "을", "를")} 맞는 말로 기억하기`, `Remember “${word}” as correct`), onclick: () => { setOwnWords([...ownWords(), word]); leave(); } }, icon("check", 16))), chips);
    return card;
  }
  private async editOwn() {
    const text = h("textarea", { rows: 10, value: ownWords().join("\n"), spellcheck: false });
    const words = await dialog({ title: L("맞는 말로 기억한 낱말", "Words remembered as correct"), body: h("div", {}, h("p", {}, L("한 줄에 하나씩 적습니다. 이 브라우저에만 저장됩니다.", "One word per line. They are kept in this browser only.")), text), read: () => text.value });
    if (words === undefined) return;
    setOwnWords(words.split(/\s+/).filter(Boolean));
    void this.spell();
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
    const count = h("p", { class: "hint", role: "status" });
    const data = h("textarea", { rows: 8, required: true, spellcheck: false, value: `${names.join("\t")}\n`, "aria-label": L("데이터", "Data"), oninput: () => tell() });
    const known = (rows: string[][]) => rows[0]?.map((name) => name.trim()).filter((name) => names.includes(name)) ?? [];
    const tell = () => {
      const rows = parseRows(data.value), found = known(rows), missing = names.filter((name) => !found.includes(name));
      count.textContent = rows.length < 2 ? "" : [L(`문서 ${rows.length - 1}개를 만듭니다.`, `This makes ${rows.length - 1} document(s).`), missing.length && L(`데이터에 없는 필드는 그대로 둡니다: ${missing.join(", ")}`, `Fields without data stay as they are: ${missing.join(", ")}`)].filter(Boolean).join(" ");
    };
    const load = async (file: File) => {
      try {
        const bytes = await unprotected(new Uint8Array(await file.arrayBuffer()), file.name), kind = bytes && kindOf(bytes, file.name);
        if (!bytes) return;
        if (kind !== "xlsx" && kind !== "xls" && kind !== "csv") return void toast(L("엑셀이나 CSV 파일을 골라 주세요", "Choose an Excel or CSV file"), { kind: "error" });
        const { openBook, recordsOf } = await import("../convert/book.ts"), rows = recordsOf(await openBook(bytes, kind, baseName(file.name)), names);
        if (!rows) return void toast(L(`이 문서의 필드 이름이 있는 줄을 찾지 못했습니다. 필드 이름: ${names.join(", ")}`, `No row holds the field names of this document: ${names.join(", ")}`), { kind: "error" });
        data.value = writeRows(rows, "\t");
        tell();
      } catch (error) { this.editor.onError(error); }
    };
    const input = h("input", { type: "file", accept: SHEETS, hidden: true, "aria-label": L("엑셀, CSV 파일", "Excel or CSV file"), onchange: () => { if (input.files?.[0]) void load(input.files[0]); input.value = ""; } });
    const rows = await dialog({
      title: L("표 데이터로 여러 벌 만들기", "Make one document per row"), wide: true, ok: L("만들기", "Create"),
      body: h("div", {}, h("p", {}, L("엑셀 파일을 고르거나, 복사한 표를 붙여 넣으세요. 한 줄마다 문서가 하나씩 만들어집니다. 첫 줄에는 아래의 필드 이름이 있어야 합니다.", "Choose an Excel file, or paste a copied table. Every row makes one document. The first row needs the field names below.")), h("div", { class: "chips" }, ...names.map((name) => h("span", {}, name))),
        h("div", { class: "actions" }, h("button", { type: "button", class: "button", onclick: () => input.click() }, icon("open", 16), L("엑셀, CSV 파일 고르기", "Choose an Excel or CSV file")),
          // Excel needs the mark at the start to read Korean.
          h("button", { type: "button", class: "text", onclick: () => download(`\uFEFF${writeRows([names], ",")}\r\n`, `${baseName(this.editor.name) || L("문서", "Document")} ${L("데이터", "data")}.csv`, "text/csv") }, L("엑셀용 빈 표 받기", "Download an empty table"))), input, data, count),
      read: () => {
        const parsed = parseRows(data.value);
        if (parsed.length > 1 && known(parsed).length) return parsed;
        toast(parsed.length < 2 ? L("데이터 줄이 없습니다", "There are no rows of data") : L("첫 줄에 이 문서의 필드 이름이 없습니다", "The first row has no field name of this document"), { kind: "error" });
        return undefined;
      },
    });
    if (!rows) return;
    try {
      const base = baseName(this.editor.name) || L("문서", "Document");
      let stopped = false;
      const zip = await mergeDocuments(this.editor, rows, base, (part) => this.progress(part, L(`문서를 만드는 중 ${Math.floor(part * 100)}%`, `Making the documents, ${Math.floor(part * 100)}%`), () => { stopped = true; }), () => stopped);
      this.progress(null);
      if (!zip) return;
      download(zip as BlobPart, `${base}.zip`, "application/zip");
      toast(L(`문서 ${rows.length - 1}개를 ZIP으로 저장했습니다`, `${rows.length - 1} documents saved as a ZIP file`));
    } catch (error) { this.progress(null); this.editor.onError(error); }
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
      h("button", { type: "button", class: "round", "aria-label": L(`‘${one.name}’ 지우기`, `Delete “${one.name}”`), onclick: () => void confirm(L("책갈피 지우기", "Delete bookmark"), L(`${josa(one.name, "을", "를")} 지울까요?`, `Delete “${one.name}”?`), L("지우기", "Delete"), true).then((yes) => { if (yes) { this.editor.change(L("책갈피 지우기", "Delete bookmark"), () => done(this.editor.doc.raw.deleteBookmark(one.sec, one.para, one.ctrlIdx))); this.bookmarks(); } }) }, icon("trash", 16)))),
    h("div", { class: "actions" }, add));
  }
}
