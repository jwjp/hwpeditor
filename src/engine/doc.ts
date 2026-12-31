import type { HwpDocument } from "@rhwp/core";
import { length } from "../util.ts";
import type { Cell, CellBlock, CaretRect, CharProps, Ctx, Field, Heading, Hit, HitTest, Memo, ObjectRef, PageInfo, ParaProps, Pos, Range, Rect, Step, Style, TableRef } from "./types.ts";

const J = JSON.stringify;
const parse = <T>(json: string): T => JSON.parse(json) as T;
/** Marks the caret places that objects take up in the text of a paragraph. */
export const OBJECT = "\uFFFC";

interface Done { ok?: boolean; error?: string; message?: string; charOffset?: number; logicalOffset?: number; paraIdx?: number; cellParaIndex?: number; cellParaIdx?: number; hfParaIndex?: number; fnParaIndex?: number; controlIdx?: number }
function done(json: string): Done {
  const result = parse<Done>(json);
  if (result.ok === false) throw new Error(result.message ?? result.error ?? "The engine refused the change");
  return result;
}

export const sameCtx = (a: Ctx, b: Ctx) => J(a) === J(b);
export const comparePlace = (a: { p: number; o: number }, b: { p: number; o: number }) => a.p - b.p || a.o - b.o;

/** Path JSON of paragraph `p` in a cell. */
export const pathOf = (path: Step[], p = 0) => J(path.map((step, index) => (index === path.length - 1 ? { ...step, cellParaIndex: p } : step)));
const firstPara = (path: Step[]) => path.map((step, index) => (index === path.length - 1 ? { ...step, cellParaIndex: 0 } : step));

/** One set of editing calls for the body, cells, text boxes, headers, footers and notes. */
export class Doc {
  readonly raw: HwpDocument;
  constructor(raw: HwpDocument) { this.raw = raw; }

  // Pages

  pages = () => parse<PageInfo[]>(this.raw.getAllPageInfo());
  get pageCount() { return this.raw.pageCount(); }
  get sectionCount() { return this.raw.getSectionCount(); }

  // Paragraph lists

  paraCount(ctx: Ctx): number {
    switch (ctx.t) {
      case "body": return this.raw.getParagraphCount(ctx.sec);
      case "cell": return this.raw.getCellParagraphCountByPath(ctx.sec, ctx.para, pathOf(ctx.path));
      case "hf": return parse<{ paraCount: number }>(this.raw.getHeaderFooterParaInfo(ctx.sec, ctx.header, ctx.apply, 0)).paraCount;
      case "note": return this.noteTexts(ctx).length;
    }
  }

  private noteTexts(ctx: Ctx & { t: "note" }) {
    return parse<{ texts: string[] }>(this.raw.getFootnoteInfo(ctx.sec, ctx.para, ctx.ctl)).texts;
  }

  /** Length in caret places. */
  paraLength(ctx: Ctx, p: number): number {
    switch (ctx.t) {
      case "body": return this.raw.getLogicalLength(ctx.sec, p);
      case "cell": return this.raw.getCellLogicalLengthByPath(ctx.sec, ctx.para, pathOf(ctx.path, p));
      case "hf": return parse<{ charCount: number }>(this.raw.getHeaderFooterParaInfo(ctx.sec, ctx.header, ctx.apply, p)).charCount;
      case "note": return length(this.noteTexts(ctx)[p] ?? "");
    }
  }

  /** The characters of a paragraph, one entry for each caret place. */
  chars(ctx: Ctx, p: number): string[] {
    switch (ctx.t) {
      case "body": {
        const text = [...this.raw.getTextRange(ctx.sec, p, 0, this.raw.getParagraphLength(ctx.sec, p))];
        const size = this.raw.getLogicalLength(ctx.sec, p);
        if (size === text.length) return text;
        const all = Array<string>(size).fill(OBJECT);
        text.forEach((char, index) => (all[this.raw.textToLogicalOffset(ctx.sec, p, index + 1) - 1] = char));
        return all;
      }
      case "cell": {
        const path = pathOf(ctx.path, p);
        const size = this.raw.getCellLogicalLengthByPath(ctx.sec, ctx.para, path);
        const count = this.raw.getCellParagraphLengthByPath(ctx.sec, ctx.para, path);
        if (size === count) return [...this.raw.getTextInCellByPath(ctx.sec, ctx.para, path, 0, count)];
        return Array.from({ length: size }, (_, index) => this.raw.getTextAtCellCaretByPath(ctx.sec, ctx.para, path, index, 1) || OBJECT);
      }
      case "hf": return [...parse<{ text: string }>(this.raw.getHeaderFooterParaInfo(ctx.sec, ctx.header, ctx.apply, p)).text];
      case "note": return [...(this.noteTexts(ctx)[p] ?? "")];
    }
  }

  /** Formatting calls count characters only, without the objects between them. */
  toText(ctx: Ctx, p: number, o: number): number {
    if (ctx.t === "body") return this.raw.logicalToTextOffset(ctx.sec, p, o);
    if (ctx.t !== "cell") return o;
    const path = pathOf(ctx.path, p);
    if (this.raw.getCellLogicalLengthByPath(ctx.sec, ctx.para, path) === this.raw.getCellParagraphLengthByPath(ctx.sec, ctx.para, path)) return o;
    return this.chars(ctx, p).slice(0, o).filter((char) => char !== OBJECT).length;
  }
  fromText(ctx: Ctx, p: number, offset: number): number {
    if (ctx.t === "body") return this.raw.textToLogicalOffset(ctx.sec, p, offset);
    if (ctx.t !== "cell") return offset;
    let seen = 0;
    const chars = this.chars(ctx, p);
    for (let index = 0; index < chars.length; index++) {
      if (chars[index] !== OBJECT && seen++ === offset) return index;
    }
    return chars.length;
  }

  caretRect(pos: Pos, page = 0): CaretRect | null { return this.placeOf(pos, page) ?? this.besideEmpty(pos, page); }
  /** The engine has no place for the caret in an empty paragraph that only holds floating objects. */
  private besideEmpty({ ctx, p }: Pos, page: number): CaretRect | null {
    try {
      if (this.paraLength(ctx, p)) return null;
      for (let above = p - 1; above >= Math.max(0, p - 20); above--) {
        const rect = this.placeOf({ ctx, p: above, o: this.paraLength(ctx, above) }, page);
        if (!rect) continue;
        const start = this.placeOf({ ctx, p: above, o: 0 }, page) ?? rect;
        return { ...rect, x: start.x, y: rect.y + rect.height * 1.6 * (p - above) };
      }
      const below = this.placeOf({ ctx, p: p + 1, o: 0 }, page);
      if (below) return { ...below, y: Math.max(0, below.y - below.height * 1.6) };
      const info = this.pages()[page];
      return info ? { pageIndex: page, x: info.bodyLeft, y: info.marginTop, height: 13.3 } : null;
    } catch {
      return null;
    }
  }
  private placeOf(pos: Pos, page: number): CaretRect | null {
    const { ctx, p, o } = pos;
    try {
      switch (ctx.t) {
        case "body": return parse(this.raw.getCursorRect(ctx.sec, p, o));
        case "cell": return parse(this.raw.getCursorRectByPathNear(ctx.sec, ctx.para, pathOf(ctx.path, p), o, page));
        case "hf": return parse(this.raw.getCursorRectInHeaderFooter(ctx.sec, ctx.header, ctx.apply, p, o, page));
        case "note": return parse(this.raw.getCursorRectInNote(ctx.sec, ctx.para, ctx.ctl, p, o));
      }
    } catch {
      return null;
    }
  }

  // Text

  /** Lets text at the edge of a form field go into the field, where it would otherwise land behind it. */
  private intoField<T>({ ctx, p, o }: Pos, run: () => T): T {
    const { raw } = this;
    let active = false;
    if (ctx.t === "body" || ctx.t === "cell") {
      const at = this.toText(ctx, p, o);
      const path = ctx.t === "cell" ? pathOf(ctx.path, p) : "";
      const { inField } = parse<{ inField: boolean }>(ctx.t === "body" ? raw.getFieldInfoAt(ctx.sec, p, at) : raw.getFieldInfoAtByPath(ctx.sec, ctx.para, path, at));
      if (inField) {
        active = true;
        if (ctx.t === "body") raw.setActiveField(ctx.sec, p, at);
        else raw.setActiveFieldByPath(ctx.sec, ctx.para, path, at);
      }
    }
    try {
      return run();
    } finally {
      if (active) raw.clearActiveField();
    }
  }

  /** Inserts text without paragraph breaks. */
  insert(pos: Pos, text: string): Pos { return this.intoField(pos, () => this.insertHere(pos, text)); }
  private insertHere({ ctx, p, o }: Pos, text: string): Pos {
    // The first character of a note stands for its number, which has to stay in front.
    if (ctx.t === "note" && p === 0) o = Math.max(o, 1);
    switch (ctx.t) {
      case "body": this.raw.insertTextLogical(ctx.sec, p, o, text); break;
      case "cell": this.raw.replaceTextAtCellCaretByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), o, 0, text); break;
      case "hf": this.raw.insertTextInHeaderFooter(ctx.sec, ctx.header, ctx.apply, p, o, text); break;
      case "note": this.raw.insertTextInFootnote(ctx.sec, ctx.para, ctx.ctl, p, o, text); break;
    }
    return { ctx, p, o: o + length(text) };
  }

  /**
   * Replaces `count` characters. In long documents the engine can skip moving the rest of the text
   * between pages; then this returns true and `settle` has to follow.
   */
  replaceFast(pos: Pos, count: number, text: string): boolean { return this.intoField(pos, () => this.replaceHere(pos, count, text)); }
  private replaceHere({ ctx, p, o }: Pos, count: number, text: string): boolean {
    // The quick way takes 8 characters at most and no tabs.
    if (ctx.t === "body" && count <= 8 && [...text].length <= 8 && !/[\t\n]/.test(text) && this.raw.getLogicalLength(ctx.sec, p) === this.raw.getParagraphLength(ctx.sec, p)) {
      return parse<{ documentPaginationPending?: boolean }>(this.raw.replaceBodyTextLocal(ctx.sec, p, o, count, text)).documentPaginationPending === true;
    }
    if (count) this.remove({ ctx, a: { p, o }, b: { p, o: o + count } });
    if (text) this.insertHere({ ctx, p, o }, text);
    return false;
  }
  settle() { this.raw.flushDeferredPagination(); }

  /**
   * Paragraphs that start a page although the page before has room for them, counted from the end of
   * their section so that they stay the same while text before them changes.
   */
  earlyStarts(): string[] {
    const found: string[] = [];
    const pages = this.pages();
    for (let page = 1; page < pages.length; page++) {
      const { sectionIndex: sec, columns } = pages[page];
      const before = pages[page - 1];
      if (before.sectionIndex !== sec || (columns?.length ?? 1) > 1 || !before.footerArea) continue;
      const { para } = parse<{ para?: number }>(this.raw.getPositionOfPage(page));
      if (!para) continue;
      const ctx: Ctx = { t: "body", sec };
      const first = this.caretRect({ ctx, p: para, o: 0 });
      const last = this.caretRect({ ctx, p: para - 1, o: this.paraLength(ctx, para - 1) });
      if (first?.pageIndex !== page || last?.pageIndex !== page - 1) continue;
      if (before.footerArea.y - last.y - last.height * 1.7 > first.height * 2.5) found.push(`${sec}:${this.paraCount(ctx) - para}`);
    }
    return found;
  }
  /**
   * Lays out a section from scratch. The engine takes the stored line positions as page starts, also
   * where they are out of date; a change of the margins is what makes it forget them.
   */
  layOut(sec: number) {
    const page = parse<{ marginLeft: number }>(this.raw.getPageDef(sec));
    done(this.raw.setPageDef(sec, J({ ...page, marginLeft: page.marginLeft + 2000 })));
    done(this.raw.setPageDef(sec, J(page)));
  }

  remove(range: Range): Pos {
    const { ctx, a, b } = range;
    if (!comparePlace(a, b)) return { ctx, ...a };
    try {
      return this.removeRange(range);
    } catch (error) {
      // The engine refuses ranges that touch a place with several floating objects.
      if ((ctx.t !== "body" && ctx.t !== "cell") || error instanceof WebAssembly.RuntimeError) throw error;
      return this.removeText(range);
    }
  }
  /** Takes away the text of a range and the paragraphs in it, but leaves objects at its edges. */
  private removeText({ ctx, a, b }: Range): Pos {
    const cut = (p: number, from: number, to: number) => {
      const start = this.toText(ctx, p, from);
      const count = this.toText(ctx, p, to) - start;
      if (count <= 0) return;
      if (ctx.t === "body") done(this.raw.deleteText(ctx.sec, p, start, count));
      else if (ctx.t === "cell") done(this.raw.deleteTextInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), start, count));
    };
    if (a.p === b.p) cut(a.p, a.o, b.o);
    else {
      cut(b.p, 0, b.o);
      for (let p = b.p - 1; p > a.p; p--) cut(p, 0, this.paraLength(ctx, p));
      cut(a.p, a.o, this.paraLength(ctx, a.p));
      for (let p = b.p; p > a.p; p--) this.merge(ctx, p);
    }
    return { ctx, ...a };
  }
  private removeRange({ ctx, a, b }: Range): Pos {
    const at = { ctx, ...a };
    switch (ctx.t) {
      case "body": done(this.raw.deleteRangeLogical(ctx.sec, a.p, a.o, b.p, b.o)); break;
      case "cell": done(this.raw.deleteRangeInCellByPathLogical(ctx.sec, ctx.para, pathOf(ctx.path), a.p, a.o, b.p, b.o)); break;
      case "hf": done(this.raw.replaceRangeInHeaderFooter(ctx.sec, ctx.header, ctx.apply, a.p, a.o, b.p, b.o, "")); break;
      case "note": {
        const cut = (p: number, from: number, to: number) => to > from && done(this.raw.deleteTextInFootnote(ctx.sec, ctx.para, ctx.ctl, p, from, to - from));
        if (a.p === b.p) cut(a.p, a.o, b.o);
        else {
          cut(b.p, 0, b.o);
          for (let p = b.p; p > a.p; p--) {
            if (p < b.p) cut(p, 0, this.paraLength(ctx, p));
            if (p === a.p + 1) cut(a.p, a.o, this.paraLength(ctx, a.p));
            done(this.raw.mergeParagraphInFootnote(ctx.sec, ctx.para, ctx.ctl, p));
          }
        }
      }
    }
    return at;
  }

  /**
   * Equations and the text of notes can only be written in the body. For a cell they are made at the
   * end of the body, copied over and taken away again. Returns the number of the control in its paragraph.
   */
  insertEquation({ ctx, p, o }: Pos, script: string, size: number, color: number) {
    if (ctx.t === "body") done(this.raw.insertEquation(ctx.sec, p, o, script, size, color));
    else {
      this.throughBody({ ctx, p, o }, (sec, para, at) => done(this.raw.insertEquation(sec, para, at, script, size, color)).controlIdx ?? 0, (sec, para, ctl) => this.raw.deleteEquationControl(sec, para, ctl));
      this.padForEquation(ctx, size);
    }
  }
  /** Equations are drawn a little lower than their place, and cells would cut them off. */
  private padForEquation(ctx: Ctx, size: number) {
    const table = this.tableAt(ctx);
    if (!table) return;
    const at = [table.sec, table.para, J(table.path), table.cell] as const, need = Math.round(size * 0.7);
    const { paddingLeft, paddingRight, paddingTop, paddingBottom } = parse<Record<string, number>>(this.raw.getCellPropertiesByPath(...at));
    if (paddingBottom < need) done(this.raw.setCellPropertiesByPath(...at, J({ applyInnerMargin: true, paddingLeft, paddingRight, paddingTop, paddingBottom: need })));
  }
  insertNote({ ctx, p, o }: Pos, end: boolean, text: string) {
    const make = (sec: number, para: number, at: number) => {
      const { controlIdx = 0 } = done(end ? this.raw.insertEndnote(sec, para, at) : this.raw.insertFootnote(sec, para, at));
      const note: Ctx = { t: "note", sec, para, ctl: controlIdx };
      let place: Pos = { ctx: note, p: 0, o: this.paraLength(note, 0) };
      text.split("\n").forEach((line, index) => { if (index) place = this.split(place); if (line) place = this.insert(place, line); });
      return controlIdx;
    };
    if (ctx.t === "body") return make(ctx.sec, p, this.toText(ctx, p, o));
    this.throughBody({ ctx, p, o }, (sec, para) => make(sec, para, this.raw.getParagraphLength(sec, para)), (sec, para, ctl) => this.raw.deleteFootnote(sec, para, ctl));
    return 0;
  }
  /** A note of a cell: its paragraph, its control there, and its text. The engine has no caret for these. */
  cellNote(sec: number, para: number, path: Step[], ctl: number): { at: Pos; end: boolean; text: string } | null {
    try {
      const { texts } = parse<{ texts: string[] }>(this.raw.getFootnoteInfoByPath(sec, para, J(path), ctl));
      const ctx: Ctx = { t: "cell", sec, para, path }, p = path[path.length - 1].cellParaIndex;
      const o = this.chars(ctx, p).flatMap((char, index) => (char === OBJECT ? [index] : []))[ctl];
      if (o === undefined) return null;
      const place = J(path), page = this.caretRect({ ctx, p, o })?.pageIndex ?? 0;
      // Only footnotes are listed with their pages.
      let end = true;
      for (let near = Math.max(0, page - 1); end && near <= Math.min(this.pageCount - 1, page + 1); near++) for (let index = 0; end; index++) {
        try {
          const from = parse<{ sectionIdx: number; paraIdx: number; notePath?: Step[]; noteControlIdx: number }>(this.raw.getPageFootnoteInfo(near, index));
          if (from.sectionIdx === sec && from.paraIdx === para && from.noteControlIdx === ctl && J(from.notePath ?? []) === place) end = false;
        } catch { break; }
      }
      return { at: { ctx, p, o }, end, text: texts.map((line, index) => (index ? line : line.trimStart())).join("\n") };
    } catch { return null; }
  }
  /** The note of a cell beside the caret. */
  cellNoteAt({ ctx, p, o }: Pos) {
    if (ctx.t !== "cell") return null;
    const chars = this.chars(ctx, p);
    for (const index of [o - 1, o]) {
      if (chars[index] !== OBJECT) continue;
      const found = this.cellNote(ctx.sec, ctx.para, JSON.parse(pathOf(ctx.path, p)) as Step[], chars.slice(0, index).filter((char) => char === OBJECT).length);
      if (found) return found;
    }
    return null;
  }
  /** Puts a new note in the place of an old one, or only removes it. */
  replaceCellNote({ at, end }: { at: Pos; end: boolean }, text: string | null) {
    const { ctx, p, o } = at as Pos & { ctx: Ctx & { t: "cell" } }, path = pathOf(ctx.path, p);
    const count = () => { let notes = 0; const all = this.chars(ctx, p).filter((char) => char === OBJECT).length; for (let ctl = 0; ctl < all; ctl++) try { parse(this.raw.getFootnoteInfoByPath(ctx.sec, ctx.para, path, ctl)); notes++; } catch { /* Another object. */ } return notes; };
    const before = count();
    this.remove({ ctx, a: { p, o }, b: { p, o: o + 1 } });
    if (count() !== before - 1) throw new Error("The note was not found at its place");
    if (text !== null) this.insertNote(at, end, text);
  }
  private throughBody({ ctx, p, o }: Pos, make: (sec: number, para: number, at: number) => number, drop: (sec: number, para: number, ctl: number) => string) {
    if (ctx.t !== "cell") throw new Error("Only the body and cells take this");
    const { raw } = this, para = raw.getParagraphCount(ctx.sec) - 1;
    const ctl = make(ctx.sec, para, raw.getLogicalLength(ctx.sec, para));
    try {
      done(raw.copyControl(ctx.sec, para, "", ctl));
      done(raw.pasteInternalInCellByPathLogical(ctx.sec, ctx.para, pathOf(ctx.path, p), o));
    } finally {
      raw.clearClipboard();
      done(drop(ctx.sec, para, ctl));
    }
  }

  split(pos: Pos): Pos {
    const { ctx, p, o } = pos;
    // An empty field at the caret would move down with the rest, so it holds a character meanwhile.
    if (this.inEmptyField(pos)) {
      const after = this.splitHere(this.insert(pos, "x"));
      this.removeText({ ctx, a: { p, o }, b: { p, o: o + 1 } });
      return after;
    }
    return this.splitHere(pos);
  }
  private inEmptyField(pos: Pos): boolean {
    const range = this.fieldAt(pos);
    return !!range && range.a.o === range.b.o;
  }
  /** What the form field at a place holds. */
  fieldAt({ ctx, p, o }: Pos): Range | null {
    if (ctx.t !== "body" && ctx.t !== "cell") return null;
    const at = this.toText(ctx, p, o);
    const one = parse<{ inField: boolean; startCharIdx: number; endCharIdx: number }>(ctx.t === "body" ? this.raw.getFieldInfoAt(ctx.sec, p, at) : this.raw.getFieldInfoAtByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), at));
    return one.inField ? { ctx, a: { p, o: this.fromText(ctx, p, one.startCharIdx) }, b: { p, o: this.fromText(ctx, p, one.endCharIdx) } } : null;
  }
  private splitHere({ ctx, p, o }: Pos): Pos {
    switch (ctx.t) {
      case "body": done(this.raw.splitParagraph(ctx.sec, p, o)); break;
      case "cell": done(this.raw.splitParagraphInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), o)); break;
      case "hf": done(this.raw.splitParagraphInHeaderFooter(ctx.sec, ctx.header, ctx.apply, p, o)); break;
      case "note": done(this.raw.splitParagraphInFootnote(ctx.sec, ctx.para, ctx.ctl, p, o)); break;
    }
    return { ctx, p: p + 1, o: 0 };
  }

  /** Joins a paragraph to the one before it. */
  merge(ctx: Ctx, p: number): Pos {
    const o = this.paraLength(ctx, p - 1);
    switch (ctx.t) {
      case "body": done(this.raw.mergeParagraph(ctx.sec, p)); break;
      case "cell": done(this.raw.mergeParagraphInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path, p))); break;
      case "hf": done(this.raw.mergeParagraphInHeaderFooter(ctx.sec, ctx.header, ctx.apply, p)); break;
      case "note": done(this.raw.mergeParagraphInFootnote(ctx.sec, ctx.para, ctx.ctl, p)); break;
    }
    return { ctx, p: p - 1, o };
  }

  textOf({ ctx, a, b }: Range): string {
    const lines: string[] = [];
    for (let p = a.p; p <= b.p; p++) {
      lines.push(this.chars(ctx, p).slice(p === a.p ? a.o : 0, p === b.p ? b.o : undefined).filter((char) => char !== OBJECT).join(""));
    }
    return lines.join("\n");
  }

  selectionRects({ ctx, a, b }: Range, page: number): Rect[] {
    try {
      switch (ctx.t) {
        case "body": return parse(this.raw.getSelectionRects(ctx.sec, a.p, a.o, b.p, b.o));
        case "cell": return parse(this.raw.getSelectionRectsInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path), a.p, a.o, b.p, b.o));
        case "hf": return parse(this.raw.getSelectionRectsInHeaderFooter(ctx.sec, ctx.header, ctx.apply, page, a.p, a.o, b.p, b.o));
        case "note": {
          const { pageNum, footnoteIndex } = parse<{ pageNum: number; footnoteIndex: number }>(this.raw.getNoteEditInfo(ctx.sec, ctx.para, ctx.ctl));
          return parse(this.raw.getSelectionRectsInFootnote(pageNum, footnoteIndex, a.p, a.o, b.p, b.o));
        }
      }
    } catch {
      return [];
    }
  }

  // Formatting

  charProps({ ctx, p, o }: Pos): CharProps {
    const at = this.toText(ctx, p, o);
    try {
      switch (ctx.t) {
        case "body": return parse(this.raw.getCharPropertiesAt(ctx.sec, p, at));
        case "cell": return parse(this.raw.getCellCharPropertiesAtByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), at));
        case "hf": return parse(this.raw.getCharPropertiesInHeaderFooter(ctx.sec, ctx.header, ctx.apply, p, at));
        case "note": return {};
      }
    } catch {
      return {};
    }
  }

  formatChars({ ctx, a, b }: Range, props: CharProps) {
    if (ctx.t === "note") return;
    if (ctx.t === "hf") {
      done(this.raw.applyCharFormatInHeaderFooter(ctx.sec, ctx.header, ctx.apply, a.p, a.o, b.p, b.o, J(props)));
      return;
    }
    for (let p = a.p; p <= b.p; p++) {
      const from = p === a.p ? this.toText(ctx, p, a.o) : 0;
      const to = this.toText(ctx, p, p === b.p ? b.o : this.paraLength(ctx, p));
      if (from === to && a.p === b.p && !(a.o === 0 && this.paraLength(ctx, p) === 0)) continue;
      if (ctx.t === "body") done(this.raw.applyCharFormat(ctx.sec, p, from, to, J(props)));
      else done(this.raw.applyCharFormatInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), from, to, J(props)));
    }
  }

  paraProps(ctx: Ctx, p: number): ParaProps {
    try {
      switch (ctx.t) {
        case "body": return parse(this.raw.getParaPropertiesAt(ctx.sec, p));
        case "cell": return parse(this.raw.getCellParaPropertiesAtByPath(ctx.sec, ctx.para, pathOf(ctx.path, p)));
        case "hf": return parse(this.raw.getParaPropertiesInHf(ctx.sec, ctx.header, ctx.apply, p));
        case "note": return parse(this.raw.getParaPropertiesInFootnote(ctx.sec, ctx.para, ctx.ctl, p));
      }
    } catch {
      return {};
    }
  }

  formatPara(ctx: Ctx, p: number, props: ParaProps) {
    if (props.fillType || props.borderTop || props.borderBottom || props.borderLeft || props.borderRight) {
      // The engine draws lines on the sides that are left out.
      const { borderTop, borderBottom, borderLeft, borderRight, fillType, fillColor } = this.paraProps(ctx, p);
      props = { borderTop, borderBottom, borderLeft, borderRight, fillType, fillColor, ...props };
    }
    const json = J(props);
    switch (ctx.t) {
      case "body": done(this.raw.applyParaFormat(ctx.sec, p, json)); break;
      case "cell": done(this.raw.applyParaFormatInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), json)); break;
      case "hf": done(this.raw.applyParaFormatInHf(ctx.sec, ctx.header, ctx.apply, p, json)); break;
      case "note": done(this.raw.applyParaFormatInFootnote(ctx.sec, ctx.para, ctx.ctl, p, json)); break;
    }
  }

  styles = () => parse<Style[]>(this.raw.getStyleList());
  styleAt(ctx: Ctx, p: number): number {
    try {
      if (ctx.t === "body") return parse<{ id: number }>(this.raw.getStyleAt(ctx.sec, p)).id;
      if (ctx.t === "cell") return parse<{ id: number }>(this.raw.getCellStyleAtByPath(ctx.sec, ctx.para, pathOf(ctx.path, p))).id;
    } catch { /* No style to show. */ }
    return -1;
  }
  applyStyle(ctx: Ctx, p: number, id: number) {
    if (ctx.t === "body") done(this.raw.applyStyle(ctx.sec, p, id));
    else if (ctx.t === "cell") done(this.raw.applyCellStyleByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), id));
    else return;
    // A paragraph that was in a list before keeps "no numbering" of its own, which hides that of the heading.
    const level = /^(?:개요|Outline) (\d+)$/.exec(this.styles().find((style) => style.id === id)?.name ?? "")?.[1];
    if (level && this.paraProps(ctx, p).headType !== "Outline") this.formatPara(ctx, p, { headType: "Outline", numberingId: 0, paraLevel: Number(level) - 1 });
  }

  /** Headings in the body and in tables. The engine leaves out those whose level shows no number. */
  outline(): Heading[] {
    const found = parse<{ outline: Heading[] }>(this.raw.getOutlineNavigation()).outline.map((one) => ({ ...one, number: one.number.trim() }));
    const known = new Set(found.filter(({ cellPath }) => !cellPath?.length).map(({ section, paragraph }) => `${section}:${paragraph}`));
    const more: Heading[] = [];
    for (let section = 0; section < this.sectionCount; section++) {
      for (let paragraph = 0; paragraph < this.raw.getParagraphCount(section); paragraph++) {
        if (known.has(`${section}:${paragraph}`)) continue;
        const { headType, paraLevel = 0 } = this.paraProps({ t: "body", sec: section }, paragraph);
        if (headType !== "Outline") continue;
        const title = this.raw.getTextRange(section, paragraph, 0, this.raw.getParagraphLength(section, paragraph));
        const page = parse<{ page?: number }>(this.raw.getPageOfPosition(section, paragraph)).page ?? 0;
        more.push({ level: paraLevel + 1, number: "", title, page: page + 1, section, paragraph });
      }
    }
    return more.length ? [...found, ...more].sort((a, b) => a.section - b.section || a.paragraph - b.paragraph) : found;
  }

  /** A numbering for lists. The first one belongs to the headings, and both would count on from each other. */
  listNumbering(): number {
    this.raw.ensureDefaultNumbering();
    const own = parse<{ id: number; levelFormats: string[] }[]>(this.raw.getNumberingList()).find(({ id, levelFormats }) => id > 1 && levelFormats[0] === "^1. " && levelFormats[1] === "^2. ");
    return own?.id ?? this.raw.createNumbering(J({ levelFormats: ["^1. ", "^2. ", "^3) ", "^4) ", "(^5) ", "(^6) ", "^7 "], numberFormats: [0, 8, 0, 8, 0, 8, 1], startNumber: 1 }));
  }

  // Clipboard

  copy({ ctx, a, b }: Range): { text: string; html: string } | null {
    if (ctx.t === "body") {
      this.raw.copySelectionLogical(ctx.sec, a.p, a.o, b.p, b.o);
    } else if (ctx.t === "cell") {
      this.raw.copySelectionInCellByPathLogical(ctx.sec, ctx.para, pathOf(ctx.path), a.p, a.o, b.p, b.o);
    } else return null;
    return { text: this.raw.getClipboardText(), html: this.raw.getClipboardHtml() };
  }

  /** Pastes what the engine copied last. */
  pasteInternal({ ctx, p, o }: Pos): Pos {
    if (ctx.t === "body") return this.after(ctx, done(this.raw.pasteInternalLogical(ctx.sec, p, o)), p, o);
    if (ctx.t === "cell") return this.after(ctx, done(this.raw.pasteInternalInCellByPathLogical(ctx.sec, ctx.para, pathOf(ctx.path, p), o)), p, o);
    throw new Error("Not available here");
  }
  pasteHtml({ ctx, p, o }: Pos, html: string): Pos {
    if (ctx.t === "body") return this.after(ctx, done(this.raw.pasteHtml(ctx.sec, p, o, html)), p, o);
    if (ctx.t === "cell") return this.after(ctx, done(this.raw.pasteHtmlInCellByPathLogical(ctx.sec, ctx.para, pathOf(ctx.path, p), o, html)), p, o);
    throw new Error("Not available here");
  }
  private after(ctx: Ctx, result: Done, p: number, o: number): Pos {
    const last = this.paraCount(ctx) - 1;
    const at = Math.min(last, result.cellParaIndex ?? result.cellParaIdx ?? result.paraIdx ?? p);
    return { ctx, p: at, o: Math.min(this.paraLength(ctx, at), result.logicalOffset ?? result.charOffset ?? o) };
  }

  // Finding places

  posOfHit(hit: HitTest): Pos {
    const path = hit.cellPath;
    if (path?.length) {
      return { ctx: { t: "cell", sec: hit.sectionIndex, para: hit.parentParaIndex ?? hit.paragraphIndex, path: firstPara(path) }, p: path[path.length - 1].cellParaIndex, o: hit.charOffset };
    }
    if (hit.parentParaIndex !== undefined && hit.controlIndex !== undefined) {
      return { ctx: { t: "cell", sec: hit.sectionIndex, para: hit.parentParaIndex, path: [{ controlIndex: hit.controlIndex, cellIndex: hit.cellIndex ?? 0, cellParaIndex: 0 }] }, p: hit.cellParaIndex ?? 0, o: hit.charOffset };
    }
    return { ctx: { t: "body", sec: hit.sectionIndex }, p: hit.paragraphIndex, o: hit.charOffset };
  }
  hitTest(page: number, x: number, y: number): (HitTest & { pos: Pos }) | null {
    try {
      const hit = parse<HitTest>(this.raw.hitTest(page, x, y));
      return { ...hit, pos: this.posOfHit(hit) };
    } catch {
      return null;
    }
  }

  posOfFound(hit: Hit): Pos {
    let ctx: Ctx = { t: "body", sec: hit.sec };
    let p = hit.para;
    if (hit.cellPath?.length) {
      ctx = { t: "cell", sec: hit.sec, para: hit.cellContext?.parentPara ?? hit.para, path: firstPara(hit.cellPath) };
      p = hit.cellPath[hit.cellPath.length - 1].cellParaIndex;
    } else if (hit.cellContext) {
      const { parentPara, ctrlIdx, cellIdx, cellPara } = hit.cellContext;
      ctx = { t: "cell", sec: hit.sec, para: parentPara, path: [{ controlIndex: ctrlIdx, cellIndex: cellIdx, cellParaIndex: 0 }] };
      p = cellPara;
    }
    return { ctx, p, o: this.fromText(ctx, p, hit.charOffset) };
  }

  posOfField(field: Field): Pos {
    const { sectionIndex: sec, paraIndex: para, path } = field.location;
    if (!path?.length) return { ctx: { t: "body", sec }, p: para, o: this.fromText({ t: "body", sec }, para, field.startCharIdx) };
    const steps = path.map((step) => ({ controlIndex: step.controlIndex, cellIndex: step.cellIndex ?? 0, cellParaIndex: step.paraIndex }));
    const ctx: Ctx = { t: "cell", sec, para, path: firstPara(steps) };
    const p = steps[steps.length - 1].cellParaIndex;
    return { ctx, p, o: this.fromText(ctx, p, field.startCharIdx) };
  }

  // Tables and objects

  objects(page: number): ObjectRef[] {
    interface Item { type: ObjectRef["type"]; x: number; y: number; w: number; h: number; secIdx?: number; paraIdx?: number; parentParaIdx?: number; controlIdx?: number; cellPath?: Step[]; cellIdx?: number; noteRef?: unknown; headerFooter?: unknown; plane?: number; zOrder?: number; wrap?: string }
    return parse<{ controls: Item[] }>(this.raw.getPageControlLayout(page)).controls
      .filter((item) => item.controlIdx !== undefined && item.secIdx !== undefined && !item.noteRef && !item.headerFooter && (item.cellPath?.length || item.cellIdx === undefined))
      .map((item) => ({
        type: item.type, sec: item.secIdx!, para: (item.cellPath?.length ? item.parentParaIdx : undefined) ?? item.paraIdx ?? 0, path: item.cellPath ?? [], ctl: item.controlIdx!,
        page, x: item.x, y: item.y, w: item.w, h: item.h, wrap: item.wrap, plane: item.plane ?? 2, z: item.zOrder ?? 0,
      }));
  }

  tableOf(object: { sec: number; para: number; path: Step[]; ctl: number }): TableRef {
    return { sec: object.sec, para: object.para, path: [...object.path, { controlIndex: object.ctl, cellIndex: 0, cellParaIndex: 0 }] };
  }
  /** The table around a position, or null in the body and in text boxes. */
  tableAt(ctx: Ctx): (TableRef & { cell: number }) | null {
    if (ctx.t !== "cell") return null;
    for (let depth = ctx.path.length; depth > 0; depth--) {
      const path = ctx.path.slice(0, depth);
      try {
        this.raw.getTableDimensionsByPath(ctx.sec, ctx.para, J(path));
        const last = path[depth - 1];
        return { sec: ctx.sec, para: ctx.para, path: [...path.slice(0, -1), { ...last, cellIndex: 0, cellParaIndex: 0 }], cell: last.cellIndex };
      } catch { /* A text box: look further out. */ }
    }
    return null;
  }
  cellCtx(table: TableRef, cellIndex: number): Ctx {
    return { t: "cell", sec: table.sec, para: table.para, path: table.path.map((step, index) => (index === table.path.length - 1 ? { ...step, cellIndex, cellParaIndex: 0 } : step)) };
  }
  cells(table: TableRef): Cell[] {
    if (table.path.length === 1) return parse(this.raw.getTableCellBboxes(table.sec, table.para, table.path[0].controlIndex));
    return parse(this.raw.getTableCellBboxesByPath(table.sec, table.para, J(table.path)));
  }
  dimensions = (table: TableRef) => parse<{ rowCount: number; colCount: number }>(this.raw.getTableDimensionsByPath(table.sec, table.para, J(table.path)));
  /** Cell numbers in a block, each once. */
  cellsIn({ table, r0, c0, r1, c1 }: CellBlock): Cell[] {
    const seen = new Set<number>();
    return this.cells(table).filter((cell) => {
      const inside = cell.row <= r1 && cell.row + cell.rowSpan > r0 && cell.col <= c1 && cell.col + cell.colSpan > c0;
      return inside && !seen.has(cell.cellIdx) && !!seen.add(cell.cellIdx);
    });
  }

  objectProps(object: ObjectRef): Record<string, unknown> {
    const { sec, para, path, ctl } = object;
    const cell = path.length ? J(path) : null;
    switch (object.type) {
      case "table": { const table = this.tableOf(object); return parse(this.raw.getTablePropertiesByPath(sec, para, J(table.path))); }
      case "image": return parse(cell ? this.raw.getCellPicturePropertiesByPath(sec, para, cell, ctl) : this.raw.getPictureProperties(sec, para, ctl));
      case "equation": return parse(this.raw.getEquationProperties(sec, para, ...this.equationAt(object)));
      default: return parse(cell ? this.raw.getCellShapePropertiesByPath(sec, para, cell, ctl) : this.raw.getShapeProperties(sec, para, ctl));
    }
  }
  setObjectProps(object: ObjectRef, props: Record<string, unknown>) {
    const { sec, para, path, ctl } = object;
    const cell = path.length ? J(path) : null;
    const json = J(props);
    switch (object.type) {
      case "table": done(this.raw.setTablePropertiesByPath(sec, para, J(this.tableOf(object).path), json)); break;
      case "image": done(cell ? this.raw.setCellPicturePropertiesByPath(sec, para, cell, ctl, json) : this.raw.setPictureProperties(sec, para, ctl, json)); break;
      case "equation": done(this.raw.setEquationProperties(sec, para, ...this.equationAt(object), json)); break;
      default: done(cell ? this.raw.setCellShapePropertiesByPath(sec, para, cell, ctl, json) : this.raw.setShapeProperties(sec, para, ctl, json));
    }
  }
  /** Equations are addressed by table control, cell and paragraph, or by their own control in the body. */
  private equationAt({ path, ctl }: ObjectRef): [number, number, number] {
    if (!path.length) return [ctl, -1, -1];
    if (path.length > 1) throw new Error("Equations in nested tables are not supported");
    return [path[0].controlIndex, path[0].cellIndex, path[0].cellParaIndex];
  }
  removeObject(object: ObjectRef) {
    const { sec, para, path, ctl } = object;
    if (path.length) {
      const cell = J(path);
      if (object.type === "table") done(this.raw.deleteCellTableControlByPath(sec, para, cell, ctl));
      else if (object.type === "image") done(this.raw.deleteCellPictureControlByPath(sec, para, cell, ctl));
      else done(this.raw.deleteCellShapeControlByPath(sec, para, cell, ctl));
    } else if (object.type === "table") done(this.raw.deleteTableControl(sec, para, ctl));
    else if (object.type === "image") done(this.raw.deletePictureControl(sec, para, ctl));
    else if (object.type === "equation") done(this.raw.deleteEquationControl(sec, para, ctl));
    else done(this.raw.deleteShapeControl(sec, para, ctl));
  }

  // Lists for the side bar

  fields = () => parse<Field[]>(this.raw.getFieldList());
  memos = () => parse<Memo[]>(this.raw.getMemoList());
  bookmarks = () => parse<{ name: string; sec: number; para: number; ctrlIdx: number; charPos: number; place: { section: number; para: number; cellPath: [number, number, number][] } }[]>(this.raw.getBookmarks());
  find = (query: string, matchCase: boolean) => parse<Hit[]>(this.raw.searchAllText(query, matchCase, true));
}

export { done };
