import { insertModel, insertSteps, inSteps, sizeOf } from "../convert/build.ts";
import { fromHtml, needsReader } from "../convert/from-html.ts";
import { looksLikeMarkdown } from "../convert/from-text.ts";
import type { Model } from "../convert/model.ts";
import { Doc, OBJECT, comparePlace, done, pathOf, sameCtx } from "../engine/doc.ts";
import { HwpDocument } from "../engine/engine.ts";
import type { Cell, CellBlock, CharProps, Ctx, HitTest, ObjectRef, ParaProps, Pos, Range, Step, TableRef } from "../engine/types.ts";
import { L } from "../i18n.ts";
import { clamp, length } from "../util.ts";

const J = JSON.stringify;
const NONE = 0xffffffff;
/** The engine keeps 100 snapshots and drops older ones by itself. */
const UNDO_LIMIT = 48, UNDO_LEAST = 12;
/** Each step keeps all text and tables, some 20 KB a page, so long documents get fewer steps. This many pages take 400 MB. */
const UNDO_PAGES = 20_000;
/** Longer documents would stop for too long while their pages are put in order. */
const TIDY_PAGES = 40;

interface Selection { anchor: Pos; focus: Pos }
interface Snapshot { id: number; selection: Selection; label: string }
export type Topic = "document" | "content" | "selection" | "saved";
export type Clip = { kind: "text"; text: string } | { kind: "object" } | { kind: "cells"; text: string };

const wordClass = (char: string | undefined) =>
  char === undefined ? "" : /\s/.test(char) ? " " : char === OBJECT ? "o" : /[\p{L}\p{N}_]/u.test(char) ? "w" : "p";

export class Editor {
  doc!: Doc;
  name = "";
  /** The file that "save" writes to, if the browser allows it. */
  handle: FileSystemFileHandle | null = null;
  format: "hwp" | "hwpx" = "hwpx";
  password: string | undefined;
  dirty = false;
  selection!: Selection;
  block: CellBlock | null = null;
  object: ObjectRef | null = null;
  overwrite = false;
  readOnly = false;
  onReadOnly = () => {};
  /** Formatting chosen without a selection, for the text typed next. */
  pending: CharProps | null = null;
  painter: { char: CharProps; para: ParaProps; keep: boolean } | null = null;
  clip: Clip | null = null;
  /** Set when the caret stands at the end of a wrapped line instead of the start of the next one. */
  lineEnd = -1;
  /** Counts changes, so that views know when they are out of date. */
  version = 0;

  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private mergeKey = "";
  private mergeTime = 0;
  private preferredX = -1;
  private settleTimer = 0;
  private tidyTimer = 0;
  private knownStarts: Set<string> | null = null;
  private busy = 0;
  private composing: { at: Pos; size: number } | null = null;
  private listeners = new Map<Topic, Set<() => void>>();
  onError: (error: unknown) => void = console.error;

  on(topic: Topic, run: () => void) {
    if (!this.listeners.has(topic)) this.listeners.set(topic, new Set());
    this.listeners.get(topic)!.add(run);
  }
  emit(topic: Topic) { this.listeners.get(topic)?.forEach((run) => run()); }

  // Documents

  open(raw: HwpDocument, name: string, options: { handle?: FileSystemFileHandle | null; format?: "hwp" | "hwpx"; password?: string; dirty?: boolean } = {}) {
    clearTimeout(this.settleTimer);
    clearTimeout(this.tidyTimer);
    this.settleTimer = 0;
    this.knownStarts = null;
    const old = this.doc;
    this.doc = new Doc(raw);
    old?.raw.free();
    raw.setRenderCacheLimit(12);
    this.name = name;
    this.handle = options.handle ?? null;
    this.format = options.format ?? "hwpx";
    this.password = options.password;
    this.readOnly = false;
    this.dirty = options.dirty ?? false;
    window.setTimeout(() => { if (this.doc.raw === raw) this.learnStarts(); }, 400);
    this.undoStack = [];
    this.redoStack = [];
    this.mergeKey = "";
    this.composing = null;
    this.clip = null;
    this.clearExtras();
    const start: Pos = { ctx: { t: "body", sec: 0 }, p: 0, o: 0 };
    this.selection = { anchor: start, focus: start };
    this.version++;
    this.emit("document");
    this.emit("selection");
  }

  get ready() { return !!this.doc; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  /**
   * Runs a change as one step to undo. Changes with the same `merge` key soon after each other
   * become one step. If the change fails, the document goes back to how it was.
   */
  change<T>(label: string, run: () => T, merge = ""): T | undefined {
    if (this.busy) return run();
    if (this.working) return undefined;
    if (this.readOnly) return void this.onReadOnly();
    this.settle();
    const now = performance.now();
    const joins = merge !== "" && merge === this.mergeKey && now - this.mergeTime < 1500 && this.canUndo;
    const id = this.doc.raw.saveSnapshot();
    if (!joins) this.push(this.undoStack, { id, selection: this.selection, label });
    this.busy++;
    try {
      const result = run();
      this.mergeKey = merge;
      this.mergeTime = performance.now();
      this.dropRedo();
      this.changed();
      return result;
    } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) {
        this.doc.raw.restoreSnapshot(id);
        if (!joins) this.undoStack.pop();
        this.clampSelection();
        this.changed();
      }
      this.onError(error);
      return undefined;
    } finally {
      this.busy--;
      if (joins) this.doc.raw.discardSnapshot(id);
    }
  }

  /** Whether a change in steps is under way. Until it ends, nothing else may touch the document. */
  working = false;
  /** Puts content at the selection with pauses, so that a long one can show its progress and be stopped. Returns what was lost, or null if nothing was added. */
  async insertInSteps(model: Model, label: string, progress: (part: number) => void, stopped: () => boolean): Promise<number | null> {
    if (this.working || this.busy) return null;
    if (this.readOnly) { this.onReadOnly(); return null; }
    this.settle();
    const { raw } = this.doc, { selection } = this, id = raw.saveSnapshot();
    const turn = <R>(step: () => R): R => { this.busy++; try { return step(); } finally { this.busy--; } };
    const back = () => { raw.restoreSnapshot(id); raw.discardSnapshot(id); this.selection = selection; this.clampSelection(); this.changed(); };
    this.working = true;
    try {
      const at = turn(() => (this.collapsed ? this.caret : this.doc.remove(this.range)));
      const result = await inSteps(insertSteps(this.doc, at, model), progress, stopped, turn);
      if (!result) { back(); return null; }
      this.push(this.undoStack, { id, selection, label });
      this.mergeKey = "";
      this.dropRedo();
      turn(() => this.place(result.end));
      this.changed();
      return result.lost;
    } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) back();
      this.onError(error);
      return null;
    } finally { this.working = false; }
  }

  private push(stack: Snapshot[], entry: Snapshot) {
    stack.push(entry);
    const limit = clamp(Math.floor(UNDO_PAGES / Math.max(1, this.doc.pageCount)), UNDO_LEAST, UNDO_LIMIT);
    while (stack.length > limit) this.doc.raw.discardSnapshot(stack.shift()!.id);
  }
  private dropRedo() {
    this.redoStack.forEach(({ id }) => this.doc.raw.discardSnapshot(id));
    this.redoStack = [];
  }
  private learnStarts() {
    if (this.knownStarts || this.dirty || this.doc.pageCount > TIDY_PAGES) return;
    try { this.knownStarts = new Set(this.doc.earlyStarts()); } catch (error) { console.warn(error); }
  }
  /**
   * After text grew over the end of a page, the engine keeps the old start of the next one, which
   * leaves a page with a line or two. Such pages are filled again once the typing pauses.
   */
  private tidy() {
    const known = this.knownStarts;
    if (!known || this.readOnly || this.busy) return;
    if (this.composing) return this.tidyLater();
    this.settle();
    if (this.doc.pageCount > TIDY_PAGES) return;
    try {
      const sections = new Set(this.doc.earlyStarts().filter((start) => !known.has(start)).map((start) => Number(start.split(":")[0])));
      if (!sections.size) return;
      sections.forEach((sec) => this.doc.layOut(sec));
      // What is left has other reasons, such as page breaks and lines that stay together.
      this.doc.earlyStarts().forEach((start) => known.add(start));
      this.version++;
      this.emit("content");
      this.emit("selection");
    } catch (error) { console.warn(error); }
  }
  private tidyLater() {
    clearTimeout(this.tidyTimer);
    if (this.knownStarts) this.tidyTimer = window.setTimeout(() => this.tidy(), 1000);
  }

  private changed() {
    this.version++;
    this.dirty = true;
    this.tidyLater();
    this.emit("content");
    this.emit("selection");
  }

  undo() { this.travel(this.undoStack, this.redoStack); }
  redo() { this.travel(this.redoStack, this.undoStack); }
  private travel(from: Snapshot[], to: Snapshot[]) {
    if (this.working) return;
    this.settle();
    const entry = from.pop();
    if (!entry) return;
    this.push(to, { id: this.doc.raw.saveSnapshot(), selection: this.selection, label: entry.label });
    this.doc.raw.restoreSnapshot(entry.id);
    this.doc.raw.discardSnapshot(entry.id);
    this.mergeKey = "";
    this.selection = entry.selection;
    this.clearExtras();
    this.clampSelection();
    this.changed();
  }

  /** Finishes moving text between pages after fast typing. */
  settle() {
    if (!this.settleTimer) return;
    clearTimeout(this.settleTimer);
    this.settleTimer = 0;
    this.doc.settle();
    this.version++;
  }

  private clearExtras() {
    this.block = null;
    this.object = null;
    this.pending = null;
    this.preferredX = -1;
    this.lineEnd = -1;
  }

  /** Moves the caret to a place that exists, for example after undoing. */
  private clampSelection() {
    const fix = (pos: Pos): Pos => {
      try {
        const p = clamp(pos.p, 0, this.doc.paraCount(pos.ctx) - 1);
        return { ctx: pos.ctx, p, o: clamp(pos.o, 0, this.doc.paraLength(pos.ctx, p)) };
      } catch {
        const sec = Math.min(pos.ctx.sec, this.doc.sectionCount - 1);
        const p = "para" in pos.ctx ? clamp(pos.ctx.para, 0, this.doc.paraCount({ t: "body", sec }) - 1) : 0;
        return { ctx: { t: "body", sec }, p, o: 0 };
      }
    };
    const focus = fix(this.selection.focus);
    const anchor = fix(this.selection.anchor);
    this.selection = { anchor: sameCtx(anchor.ctx, focus.ctx) ? anchor : focus, focus };
  }

  // Selection

  get caret() { return this.selection.focus; }
  get ctx() { return this.selection.focus.ctx; }
  get collapsed() { return comparePlace(this.selection.anchor, this.selection.focus) === 0; }
  get range(): Range {
    const { anchor, focus } = this.selection;
    const [a, b] = comparePlace(anchor, focus) <= 0 ? [anchor, focus] : [focus, anchor];
    return { ctx: focus.ctx, a: { p: a.p, o: a.o }, b: { p: b.p, o: b.o } };
  }
  get table() { return this.block ? { ...this.block.table, cell: -1 } : this.object?.type === "table" ? { ...this.doc.tableOf(this.object), cell: -1 } : this.doc.tableAt(this.ctx); }

  select(focus: Pos, anchor: Pos = focus) {
    if (!sameCtx(focus.ctx, anchor.ctx)) [anchor, focus] = this.lift(anchor, focus);
    this.selection = { anchor, focus };
    this.clearExtras();
    this.mergeKey = "";
    this.emit("selection");
  }

  /** Turns two places in different cells into places in the paragraph list that holds both. */
  private lift(a: Pos, b: Pos): [Pos, Pos] {
    const ups = (pos: Pos): Pos[] => {
      const { ctx } = pos;
      if (ctx.t !== "cell") return [pos];
      const list = [pos];
      // Steps lose their paragraph numbers in contexts of inner cells only, so the outer ones are still there.
      for (let depth = ctx.path.length - 1; depth > 0; depth--) {
        const path = ctx.path.slice(0, depth);
        const p = path[depth - 1].cellParaIndex;
        list.push({ ctx: { t: "cell", sec: ctx.sec, para: ctx.para, path: [...path.slice(0, -1), { ...path[depth - 1], cellParaIndex: 0 }] }, p, o: 0 });
      }
      list.push({ ctx: { t: "body", sec: ctx.sec }, p: ctx.para, o: 0 });
      return list;
    };
    for (const one of ups(a)) {
      const two = ups(b).find((other) => sameCtx(other.ctx, one.ctx));
      if (!two) continue;
      const end = (pos: Pos, inner: Pos) => (pos === inner ? pos : { ...pos, o: this.doc.paraLength(pos.ctx, pos.p) });
      const forward = comparePlace(one, two) <= 0;
      return [forward ? one : end(one, a), forward ? end(two, b) : two];
    }
    return [b, b];
  }

  selectAll() {
    const { ctx } = this;
    const last = this.doc.paraCount(ctx) - 1;
    this.select({ ctx, p: last, o: this.doc.paraLength(ctx, last) }, { ctx, p: 0, o: 0 });
  }
  selectBlock(block: CellBlock | null) {
    this.block = block;
    this.object = null;
    if (block) {
      const cell = this.doc.cellsIn({ ...block, r0: block.r1, c0: block.c1 })[0];
      if (cell) {
        const at = { ctx: this.doc.cellCtx(block.table, cell.cellIdx), p: 0, o: 0 };
        this.selection = { anchor: at, focus: at };
      }
    }
    this.emit("selection");
  }
  selectObject(object: ObjectRef | null) {
    this.block = null;
    this.object = object;
    this.emit("selection");
  }

  /** Everything that formatting applies to: the cells of a block, or the selected text. */
  get targets(): Range[] {
    const whole = (ctx: Ctx): Range => {
      const last = this.doc.paraCount(ctx) - 1;
      return { ctx, a: { p: 0, o: 0 }, b: { p: last, o: this.doc.paraLength(ctx, last) } };
    };
    if (this.block) return this.doc.cellsIn(this.block).map((cell) => whole(this.doc.cellCtx(this.block!.table, cell.cellIdx)));
    if (this.object?.type === "table") {
      const table = this.doc.tableOf(this.object);
      const seen = new Set(this.doc.cells(table).map((cell) => cell.cellIdx));
      return [...seen].map((cell) => whole(this.doc.cellCtx(table, cell)));
    }
    return [this.range];
  }

  // Moving

  private go(pos: Pos, extend: boolean) {
    const x = this.preferredX;
    if (extend) this.select(pos, sameCtx(pos.ctx, this.selection.anchor.ctx) ? this.selection.anchor : pos);
    else this.select(pos);
    this.preferredX = x;
  }

  moveBy(delta: 1 | -1, extend = false, byWord = false) {
    if (!extend && !this.collapsed && !byWord) {
      const { ctx, a, b } = this.range;
      return this.select({ ctx, ...(delta < 0 ? a : b) });
    }
    this.go(this.neighbour(this.caret, delta, byWord, extend), extend);
    this.preferredX = -1;
  }

  /** The next place in a direction. `inside` keeps to the same cell. */
  neighbour(pos: Pos, delta: 1 | -1, byWord = false, inside = false): Pos {
    const { ctx, p, o } = pos;
    const chars = this.doc.chars(ctx, p);
    if (delta > 0 ? o < chars.length : o > 0) {
      let to = o + delta;
      if (byWord) {
        const at = (index: number) => wordClass(chars[index]);
        if (delta > 0) {
          to = o;
          const kind = at(to);
          while (to < chars.length && at(to) === kind && kind !== " ") to++;
          while (to < chars.length && at(to) === " ") to++;
        } else {
          while (to > 0 && at(to) === " ") to--;
          const kind = at(to);
          while (to > 0 && at(to - 1) === kind) to--;
        }
      }
      return { ctx, p, o: to };
    }
    const count = this.doc.paraCount(ctx);
    if (ctx.t === "body" && !inside) {
      const next = this.fromNavigation(ctx.sec, JSON.parse(this.doc.raw.navigateNextEditable(ctx.sec, p, o, delta, "[]")));
      if (next && !(next.ctx.t === "body" && next.p === p && next.o === o)) return next;
    }
    if (p + delta >= 0 && p + delta < count) return { ctx, p: p + delta, o: delta > 0 ? 0 : this.doc.paraLength(ctx, p + delta) };
    if (ctx.t === "cell" && !inside) {
      const table = this.doc.tableAt(ctx);
      if (!table || table.path.length !== ctx.path.length) return pos;
      const next = this.cellBeside(table, table.cell, delta);
      if (next !== null) {
        const to = this.doc.cellCtx(table, next);
        const last = this.doc.paraCount(to) - 1;
        return delta > 0 ? { ctx: to, p: 0, o: 0 } : { ctx: to, p: last, o: this.doc.paraLength(to, last) };
      }
      return this.outside(table, delta);
    }
    if (ctx.t === "body" && !inside) {
      const sec = ctx.sec + delta;
      if (sec >= 0 && sec < this.doc.sectionCount) {
        const to: Ctx = { t: "body", sec };
        const last = this.doc.paraCount(to) - 1;
        return delta > 0 ? { ctx: to, p: 0, o: 0 } : { ctx: to, p: last, o: this.doc.paraLength(to, last) };
      }
    }
    return pos;
  }

  private fromNavigation(sec: number, next: { type: string; sec?: number; para: number; charOffset: number; context: { parentPara: number; ctrlIdx: number; cellIdx: number }[] }): Pos | null {
    if (next.type !== "text") return null;
    const { context, para, charOffset } = next;
    sec = next.sec ?? sec;
    if (!context.length) return { ctx: { t: "body", sec }, p: para, o: charOffset };
    const path: Step[] = context.map((entry, index) => ({ controlIndex: entry.ctrlIdx, cellIndex: entry.cellIdx, cellParaIndex: context[index + 1]?.parentPara ?? 0 }));
    return { ctx: { t: "cell", sec, para: context[0].parentPara, path }, p: para, o: charOffset };
  }

  /** Cells in reading order. */
  private cellOrder(table: TableRef): Cell[] {
    const seen = new Set<number>();
    return this.doc.cells(table).filter(({ cellIdx }) => !seen.has(cellIdx) && !!seen.add(cellIdx)).sort((a, b) => a.row - b.row || a.col - b.col);
  }
  private cellBeside(table: TableRef, cell: number, delta: number): number | null {
    const order = this.cellOrder(table);
    return order[order.findIndex(({ cellIdx }) => cellIdx === cell) + delta]?.cellIdx ?? null;
  }
  /** The place just before or after a table. */
  outside(table: TableRef, delta: 1 | -1): Pos {
    const outer = table.path.slice(0, -1);
    const ctx: Ctx = outer.length ? { t: "cell", sec: table.sec, para: table.para, path: outer.map((step, index) => (index === outer.length - 1 ? { ...step, cellParaIndex: 0 } : step)) } : { t: "body", sec: table.sec };
    const p = outer.length ? outer[outer.length - 1].cellParaIndex : table.para;
    if (delta < 0) return { ctx, p, o: 0 };
    if (p + 1 < this.doc.paraCount(ctx)) return { ctx, p: p + 1, o: 0 };
    return { ctx, p, o: this.doc.paraLength(ctx, p) };
  }

  moveLine(delta: 1 | -1, extend = false) {
    const { ctx, p, o } = this.caret;
    let next: Pos;
    let x = this.preferredX;
    if (ctx.t === "body" || ctx.t === "cell") {
      const json = ctx.t === "body"
        ? this.doc.raw.moveVertical(ctx.sec, p, o, delta, x, NONE, NONE, NONE, NONE)
        : this.doc.raw.moveVerticalByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), o, delta, x);
      const hit = JSON.parse(json) as HitTest & { preferredX: number };
      next = this.doc.posOfHit(hit);
      x = hit.preferredX;
      if (extend && !sameCtx(next.ctx, ctx)) next = { ctx, p, o: delta < 0 ? 0 : this.doc.paraLength(ctx, p) };
    } else {
      const to = clamp(p + delta, 0, this.doc.paraCount(ctx) - 1);
      next = { ctx, p: to, o: Math.min(o, this.doc.paraLength(ctx, to)) };
    }
    this.go(next, extend);
    this.preferredX = x;
  }

  moveToLineEdge(end: boolean, extend = false) {
    const { ctx, p, o } = this.caret;
    if (ctx.t !== "body" && ctx.t !== "cell") return this.go({ ctx, p, o: end ? this.doc.paraLength(ctx, p) : 0 }, extend);
    const probe = this.lineEnd >= 0 ? Math.max(0, o - 1) : o;
    const line = JSON.parse(ctx.t === "body" ? this.doc.raw.getLineInfo(ctx.sec, p, probe) : this.doc.raw.getLineInfoInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), probe)) as { lineIndex: number; lineCount: number; charStart: number; charEnd: number };
    this.go({ ctx, p, o: end ? line.charEnd : line.charStart }, extend);
    if (end && line.lineIndex < line.lineCount - 1) {
      this.lineEnd = line.lineIndex;
      this.emit("selection");
    }
  }
  moveToEdge(end: boolean, extend = false) {
    const ctx: Ctx = extend ? this.ctx : { t: "body", sec: end ? this.doc.sectionCount - 1 : 0 };
    const p = end ? this.doc.paraCount(ctx) - 1 : 0;
    this.go({ ctx, p, o: end ? this.doc.paraLength(ctx, p) : 0 }, extend);
  }

  wordAt({ ctx, p, o }: Pos): Range {
    const chars = this.doc.chars(ctx, p);
    const at = o < chars.length ? o : o - 1;
    const kind = wordClass(chars[at]);
    let from = Math.max(0, at);
    let to = from;
    while (from > 0 && wordClass(chars[from - 1]) === kind) from--;
    while (to < chars.length && wordClass(chars[to]) === kind) to++;
    return { ctx, a: { p, o: from }, b: { p, o: to } };
  }

  get caretRect() {
    const { ctx, p, o } = this.caret;
    if (this.lineEnd >= 0) {
      try {
        const json = ctx.t === "body"
          ? this.doc.raw.getCursorRectOnLine(ctx.sec, p, this.lineEnd, true, NONE, NONE, NONE, NONE)
          : ctx.t === "cell" ? this.doc.raw.getCursorRectOnLineByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), this.lineEnd, true) : null;
        if (json) return JSON.parse(json);
      } catch { /* Fall back to the normal place. */ }
    }
    return this.doc.caretRect({ ctx, p, o }, this.lastPage);
  }
  /** The page last clicked, where headers and split tables are shown several times. */
  lastPage = 0;

  // Typing

  private insertAt(pos: Pos, text: string): Pos {
    const end = this.doc.insert(pos, text);
    if (this.pending) this.doc.formatChars({ ctx: pos.ctx, a: { p: pos.p, o: pos.o }, b: { p: end.p, o: end.o } }, this.pending);
    return end;
  }
  private place(pos: Pos) {
    this.selection = { anchor: pos, focus: pos };
    this.block = null;
    this.object = null;
    this.lineEnd = -1;
    this.preferredX = -1;
  }

  type(text: string) {
    if (!text || this.block || this.object) {
      if (this.block) this.place({ ctx: this.ctx, p: 0, o: 0 });
      else if (this.object) return;
    }
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    if (lines.length === 1 && this.collapsed && !this.pending && !this.overwrite) return this.typeFast(this.caret, 0, text);
    this.change(L("입력", "Typing"), () => {
      let at = this.collapsed ? this.caret : this.doc.remove(this.range);
      if (this.overwrite && this.collapsed && lines.length === 1) {
        const rest = this.doc.paraLength(at.ctx, at.p) - at.o;
        at = this.doc.remove({ ctx: at.ctx, a: at, b: { p: at.p, o: at.o + Math.min(rest, length(text)) } });
      }
      const batch = lines.length > 20;
      if (batch) this.doc.raw.beginBatch();
      try {
        lines.forEach((line, index) => {
          if (index) at = this.doc.split(at);
          if (line) at = this.insertAt(at, line);
        });
      } finally {
        if (batch) this.doc.raw.endBatch();
      }
      this.place(at);
      if (lines.length === 1) this.pending = null;
    }, lines.length === 1 ? "type" : "");
  }

  /** Typing without waiting for the pages behind, which `settle` brings up to date a moment later. */
  private typeFast(at: Pos, replaced: number, text: string) {
    if (this.readOnly) return this.onReadOnly();
    const now = performance.now();
    const joins = this.mergeKey === "type" && now - this.mergeTime < 1500 && this.canUndo;
    if (!joins) this.push(this.undoStack, { id: this.doc.raw.saveSnapshot(), selection: this.selection, label: L("입력", "Typing") });
    try {
      const waits = this.doc.replaceFast(at, replaced, text);
      if (waits || this.settleTimer) {
        clearTimeout(this.settleTimer);
        this.settleTimer = window.setTimeout(() => {
          if (this.composing) return void (this.settleTimer = window.setTimeout(() => this.finishTyping(), 600));
          this.finishTyping();
        }, 500);
      }
      this.place({ ...at, o: at.o + length(text) });
      this.mergeKey = "type";
      this.mergeTime = now;
      this.dropRedo();
      this.changed();
    } catch (error) {
      this.onError(error);
    }
  }
  private finishTyping() {
    this.settle();
    this.emit("content");
    this.emit("selection");
  }

  /** Text of an input method that is still being put together. */
  compose(text: string) {
    if (this.readOnly) return;
    if (!this.composing) {
      if (this.object) return;
      if (this.block) this.place({ ctx: this.ctx, p: 0, o: 0 });
      if (!this.collapsed) this.removeSelection();
      this.composing = { at: this.caret, size: 0 };
    }
    const { at, size } = this.composing;
    this.typeFast(at, size, text);
    this.composing.size = length(text);
    if (this.pending && text) {
      this.doc.formatChars({ ctx: at.ctx, a: at, b: { p: at.p, o: at.o + length(text) } }, this.pending);
      this.changed();
    }
  }
  endComposition(text: string) {
    if (!this.composing) return;
    this.compose(text);
    this.composing = null;
    if (text) this.pending = null;
  }
  get isComposing() { return !!this.composing; }

  removeSelection() {
    if (this.object) {
      const object = this.object;
      return this.change(L("개체 지우기", "Delete object"), () => {
        this.doc.removeObject(object);
        const ctx: Ctx = object.path.length
          ? { t: "cell", sec: object.sec, para: object.para, path: object.path.map((step, index) => (index === object.path.length - 1 ? { ...step, cellParaIndex: 0 } : step)) }
          : { t: "body", sec: object.sec };
        const p = object.path.at(-1)?.cellParaIndex ?? object.para;
        this.place({ ctx, p, o: 0 });
        this.clampSelection();
      });
    }
    if (this.block) {
      const block = this.block;
      this.change(L("셀 내용 지우기", "Clear cells"), () => this.targets.forEach((range) => this.doc.remove(range)));
      this.block = block;
      return this.emit("selection");
    }
    if (!this.collapsed) this.change(L("지우기", "Delete"), () => this.place(this.doc.remove(this.range)));
  }

  erase(delta: 1 | -1, byWord = false) {
    if (this.block || this.object || !this.collapsed) return this.removeSelection();
    const { ctx, p, o } = this.caret;
    this.change(L("지우기", "Delete"), () => {
      if (delta < 0 && o === 0) {
        const { headType } = this.doc.paraProps(ctx, p);
        // The first Backspace takes the bullet away, like in other editors.
        if (headType && headType !== "None") return this.doc.formatPara(ctx, p, { headType: "None", numberingId: 0 });
        if (p === 0) return;
        return this.place(this.doc.merge(ctx, p));
      }
      if (delta > 0 && o === this.doc.paraLength(ctx, p)) {
        if (p + 1 < this.doc.paraCount(ctx)) this.place(this.doc.merge(ctx, p + 1));
        return;
      }
      const to = this.neighbour(this.caret, delta, byWord, true);
      const [a, b] = delta < 0 ? [to, this.caret] : [this.caret, to];
      this.place(this.doc.remove({ ctx, a, b }));
    }, byWord ? "" : `erase${delta}`);
  }

  enter() {
    if (this.object) return;
    this.change(L("줄 나누기", "New paragraph"), () => {
      const at = this.collapsed ? this.caret : this.doc.remove(this.range);
      const { headType } = this.doc.paraProps(at.ctx, at.p);
      // Enter in an empty list item ends the list.
      if (headType && !["None", "Outline"].includes(headType) && this.doc.paraLength(at.ctx, at.p) === 0) {
        return this.doc.formatPara(at.ctx, at.p, { headType: "None", numberingId: 0 });
      }
      this.place(this.doc.split(at));
    });
  }

  /** Moves to the next cell; at the end of the table, a row is added. */
  tab(back: boolean) {
    const table = this.table;
    if (!table || table.cell < 0) {
      if (back) return this.indent(-1);
      const { headType } = this.doc.paraProps(this.ctx, this.caret.p);
      if (headType && headType !== "None" && this.caret.o === 0) return this.indent(1);
      return this.type("\t");
    }
    const next = this.cellBeside(table, table.cell, back ? -1 : 1);
    if (next !== null) {
      const ctx = this.doc.cellCtx(table, next);
      const last = this.doc.paraCount(ctx) - 1;
      return this.select({ ctx, p: last, o: this.doc.paraLength(ctx, last) }, { ctx, p: 0, o: 0 });
    }
    if (back) return;
    this.change(L("줄 추가", "Add row"), () => {
      const { rowCount } = this.doc.dimensions(table);
      done(this.doc.raw.insertTableRowByPath(table.sec, table.para, J(table.path), rowCount - 1, true));
      const cell = this.cellOrder(table).find(({ row }) => row === rowCount);
      if (cell) this.place({ ctx: this.doc.cellCtx(table, cell.cellIdx), p: 0, o: 0 });
    });
  }

  // Formatting

  get charProps(): CharProps {
    const { ctx, a } = this.block || this.object?.type === "table" ? this.targets[0] : this.range;
    const at = this.collapsed && !this.block && a.o > 0 ? a.o - 1 : a.o;
    return { ...this.doc.charProps({ ctx, p: a.p, o: at }), ...this.pending };
  }
  get paraProps(): ParaProps {
    const { ctx, a } = this.block || this.object?.type === "table" ? this.targets[0] : this.range;
    return this.doc.paraProps(ctx, a.p);
  }

  formatChars(props: CharProps, label = L("글자 모양", "Character format")) {
    if (this.object && this.object.type !== "table") return;
    if (!this.block && !this.object && this.collapsed) {
      const { ctx, p } = this.caret;
      if (this.doc.paraLength(ctx, p) > 0) {
        this.pending = { ...this.pending, ...props };
        return this.emit("selection");
      }
    }
    this.keepBlock(() => this.change(label, () => this.targets.forEach((range) => this.doc.formatChars(range, props)), `char${Object.keys(props)}`));
  }
  formatParas(props: ParaProps | ((props: ParaProps) => ParaProps), label = L("문단 모양", "Paragraph format")) {
    if (this.object && this.object.type !== "table") return;
    this.keepBlock(() => this.change(label, () => this.eachPara((ctx, p) => this.doc.formatPara(ctx, p, typeof props === "function" ? props(this.doc.paraProps(ctx, p)) : props))));
  }
  eachPara(run: (ctx: Ctx, p: number) => void) {
    for (const { ctx, a, b } of this.targets) for (let p = a.p; p <= b.p; p++) run(ctx, p);
  }
  private keepBlock(run: () => void) {
    const { block, object } = this;
    run();
    if (block || object) {
      this.block = block;
      this.object = object;
      this.emit("selection");
    }
  }

  toggle(name: "bold" | "italic" | "underline" | "strikethrough" | "superscript" | "subscript") {
    const on = !this.charProps[name];
    const props: CharProps = { [name]: on };
    if (name === "underline") props.underlineType = on ? "Bottom" : "None";
    if (on && name === "superscript") props.subscript = false;
    if (on && name === "subscript") props.superscript = false;
    this.formatChars(props);
  }

  applyStyle(id: number) {
    this.keepBlock(() => this.change(L("스타일", "Style"), () => this.eachPara((ctx, p) => this.doc.applyStyle(ctx, p, id))));
  }

  indent(delta: 1 | -1) {
    this.formatParas((props) => (props.headType && props.headType !== "None"
      ? { paraLevel: clamp((props.paraLevel ?? 0) + delta, 0, 6) }
      : { marginLeft: Math.max(0, (props.marginLeftRaw ?? 0) + delta * 2000) }), L("들여쓰기", "Indent"));
  }

  list(kind: "Bullet" | "Number" | "None", char = "●") {
    const { headType } = this.paraProps;
    // A list right above goes on.
    const { ctx, a } = this.range;
    const above = a.p ? this.doc.paraProps(ctx, a.p - 1) : {};
    this.formatParas(() => {
      if (kind === "None" || (headType === kind && char === "●")) return { headType: "None", numberingId: 0 };
      const numberingId = kind === "Bullet" ? this.doc.raw.ensureDefaultBullet(char) : above.headType === "Number" && above.numberingId ? above.numberingId : this.doc.listNumbering();
      return { headType: kind, numberingId, paraLevel: 0 };
    }, L("목록", "List"));
  }

  pickFormat(keep = false) {
    const { fontFamily, fontSize, bold, italic, underline, underlineType, strikethrough, textColor, shadeColor, superscript, subscript, ratios, spacings } = this.charProps;
    const { alignment, lineSpacing, lineSpacingType, marginLeftRaw, marginRightRaw, indentRaw, spacingBeforeRaw, spacingAfterRaw } = this.paraProps;
    this.painter = {
      keep,
      char: { fontName: fontFamily, fontSize, bold, italic, underline, underlineType, strikethrough, textColor, shadeColor, superscript, subscript, ratios, spacings },
      para: { alignment, lineSpacing, lineSpacingType, marginLeft: marginLeftRaw, marginRight: marginRightRaw, indent: indentRaw, spacingBefore: spacingBeforeRaw, spacingAfter: spacingAfterRaw },
    };
    this.emit("selection");
  }
  usePainter() {
    const painter = this.painter;
    if (!painter) return;
    if (this.collapsed && !this.block) {
      const word = this.wordAt(this.caret);
      this.select({ ctx: word.ctx, ...word.b }, { ctx: word.ctx, ...word.a });
    }
    const wholeParas = this.range.a.p !== this.range.b.p || (this.range.a.o === 0 && this.range.b.o === this.doc.paraLength(this.ctx, this.range.b.p));
    this.change(L("모양 붙이기", "Paint format"), () => {
      this.targets.forEach((range) => this.doc.formatChars(range, painter.char));
      if (wholeParas) this.eachPara((ctx, p) => this.doc.formatPara(ctx, p, painter.para));
    });
    if (!painter.keep) this.painter = null;
    this.emit("selection");
  }

  clearFormat() {
    this.keepBlock(() => this.change(L("서식 지우기", "Clear formatting"), () => {
      this.eachPara((ctx, p) => this.doc.applyStyle(ctx, p, 0));
      this.targets.forEach((range) => this.doc.formatChars(range, {
        fontName: "함초롬바탕", fontSize: 1000, bold: false, italic: false, underline: false, underlineType: "None", strikethrough: false, textColor: "#000000", shadeColor: "#ffffff",
        superscript: false, subscript: false, ratios: Array(7).fill(100), spacings: Array(7).fill(0),
      }));
    }));
  }

  // Clipboard

  copy(): { text: string; html: string } | null {
    if (this.object) {
      const { sec, para, path, ctl } = this.object;
      done(this.doc.raw.copyControl(sec, para, path.length ? J(path) : "", ctl));
      this.clip = { kind: "object" };
      let html = "";
      try { html = this.doc.raw.exportControlHtml(sec, para, path.length ? J(path) : "", ctl); } catch { /* Only inside this app then. */ }
      return { text: "", html };
    }
    if (this.block) {
      const { table, r0, c0, r1, c1 } = this.block;
      done(this.doc.raw.copyTableCellRangeByPath(table.sec, table.para, J(table.path), r0, c0, r1, c1));
      const rows = new Map<number, string[]>();
      for (const cell of this.doc.cellsIn(this.block).sort((a, b) => a.row - b.row || a.col - b.col)) {
        const ctx = this.doc.cellCtx(table, cell.cellIdx);
        const last = this.doc.paraCount(ctx) - 1;
        const text = this.doc.textOf({ ctx, a: { p: 0, o: 0 }, b: { p: last, o: this.doc.paraLength(ctx, last) } }).replace(/\n/g, " ");
        rows.set(cell.row, [...(rows.get(cell.row) ?? []), text]);
      }
      const text = [...rows.values()].map((row) => row.join("\t")).join("\n");
      this.clip = { kind: "cells", text };
      return { text, html: this.doc.raw.getClipboardHtml() };
    }
    if (this.collapsed) return null;
    const copied = this.doc.copy(this.range) ?? { text: this.doc.textOf(this.range), html: "" };
    const text = this.doc.textOf(this.range);
    this.clip = this.ctx.t === "body" || this.ctx.t === "cell" ? { kind: "text", text } : null;
    return { ...copied, text };
  }

  /** Puts content from another format in the place of the selection. Returns how many things could not be taken over. */
  insertContent(model: Model, label = L("붙이기", "Paste")): number {
    return this.change(label, () => {
      const { end, lost } = insertModel(this.doc, this.collapsed ? this.caret : this.doc.remove(this.range), model);
      this.place(end);
      return lost;
    }) ?? 0;
  }
  /** Takes over content that is large enough to show its progress. */
  onLarge: ((model: Model) => void) | null = null;
  /** Called after text was pasted that could be shown with its formatting. `isLast` tells whether that is still the last change. */
  onMarkdown = (_text: string, _isLast: () => boolean) => {};
  paste(text: string, html: string, plain = false) {
    if (plain) html = "";
    const clip = plain ? null : this.clip;
    // The same text means that it was copied here, where nothing was lost on the way.
    const own = !!clip && this.doc.raw.hasInternalClipboard() && (clip.kind === "object" ? !text : clip.text === text.replace(/\r\n?/g, "\n"));
    const rows = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map((row) => row.split("\t"));
    const table = this.table;
    if (table && (this.block || clip?.kind === "cells") && (rows.length > 1 || rows[0].length > 1 || clip?.kind === "cells")) return this.pasteCells(table, rows);
    const rich = html && !own && this.ctx.t !== "hf" && this.ctx.t !== "note" && needsReader(html);
    if (rich) {
      const model = fromHtml(html);
      if (this.onLarge && model.sections.some(({ blocks }) => sizeOf(blocks) > 400)) return this.onLarge(model);
      return void this.insertContent(model);
    }
    this.change(L("붙이기", "Paste"), () => {
      const at = this.collapsed ? this.caret : this.doc.remove(this.range);
      if (this.ctx.t === "hf" || this.ctx.t === "note") {
        this.place(this.doc.insert(at, text.replace(/\s*\n\s*/g, " ")));
      } else if (own && clip.kind === "object") {
        done(this.pasteControl(at));
      } else if (own) this.place(this.doc.pasteInternal(at));
      else if (html && /<(table|b|strong|i|em|u|span|h\d|li|p|img|font)\b/i.test(html)) this.place(this.doc.pasteHtml(at, html));
      else {
        this.place(at);
        this.type(text);
      }
    });
    if (!plain && !own && !this.readOnly && (this.ctx.t === "body" || this.ctx.t === "cell") && looksLikeMarkdown(text)) {
      const step = this.undoStack[this.undoStack.length - 1];
      this.onMarkdown(text, () => step === this.undoStack[this.undoStack.length - 1]);
    }
  }
  private pasteControl({ ctx, p, o }: Pos) {
    if (ctx.t === "cell") return this.doc.raw.pasteInternalInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), o);
    return this.doc.raw.pasteControl(ctx.sec, p, o);
  }
  private pasteCells(table: TableRef & { cell: number }, rows: string[][]) {
    const cells = this.doc.cells(table);
    const start = this.block ? { row: this.block.r0, col: this.block.c0 } : cells.find(({ cellIdx }) => cellIdx === table.cell)!;
    this.change(L("셀 붙이기", "Paste cells"), () => rows.forEach((row, r) => row.forEach((value, c) => {
      const cell = cells.find((one) => one.row === start.row + r && one.col === start.col + c);
      if (cell) this.setCellText(table, cell.cellIdx, value);
    })));
  }
  setCellText(table: TableRef, cell: number, value: string) {
    const ctx = this.doc.cellCtx(table, cell);
    const last = this.doc.paraCount(ctx) - 1;
    this.doc.remove({ ctx, a: { p: 0, o: 0 }, b: { p: last, o: this.doc.paraLength(ctx, last) } });
    if (value) this.doc.insert({ ctx, p: 0, o: 0 }, value);
  }
}
