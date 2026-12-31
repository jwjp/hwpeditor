import { HwpDocument } from "@rhwp/core";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { Doc, done, pathOf } from "../engine/doc.ts";
import type { CharProps, Ctx, Line, ParaProps, Pos, TableRef } from "../engine/types.ts";
import { length } from "../util.ts";
import { safeLink, type Block, type Box, type Char, type Edge, type Inline, type Model, type Para, type Section, type Table } from "./model.ts";

// Writes what was read from another format into a document. All of it runs in one batch of the
// engine, which would otherwise lay out every page again after each step.

const J = JSON.stringify;
const hu = (points: number) => Math.round(points * 100);
/** Measures of paragraphs are stored doubled. */
const raw2 = (points: number) => Math.round(points * 200);
const FORMATS = ["DIGIT", "CIRCLED_DIGIT", "ROMAN_CAPITAL", "ROMAN_SMALL", "LATIN_CAPITAL", "LATIN_SMALL", "CIRCLED_LATIN_CAPITAL", "CIRCLED_LATIN_SMALL", "HANGUL_SYLLABLE", "CIRCLED_HANGUL_SYLLABLE", "HANGUL_JAMO", "CIRCLED_HANGUL_JAMO"];
const ALIGNS: Record<string, string> = { LEFT: "left", RIGHT: "right", CENTER: "center", DISTRIBUTE: "distribute" };
const WIDTHS = [0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1, 1.5, 2, 3, 4, 5];
const NO_LINE: Line = { type: 0, width: 0, color: "#000000" };
/** A table with more cells than this is written as text. */
const MOST_CELLS = 50_000;
/** Cells in one piece of a long table. */
const PIECE = 400;

const lineOf = (edge: Edge | null): Line => {
  if (!edge) return NO_LINE;
  const mm = edge.width / 2.835;
  const width = WIDTHS.reduce((best, one, index) => (Math.abs(one - mm) < Math.abs(WIDTHS[best] - mm) ? index : best), 0);
  return { type: /DOUBLE/.test(edge.style) ? 8 : /DOT$/.test(edge.style) ? 3 : /DASH/.test(edge.style) ? 2 : 1, width, color: edge.color };
};
const charProps = (char: Char): CharProps => ({
  ...(char.font || char.latin ? { fontName: char.font || char.latin } : {}), ...(char.size ? { fontSize: hu(char.size) } : {}),
  ...(char.bold ? { bold: true } : {}), ...(char.italic ? { italic: true } : {}), ...(char.underline ? { underline: true, underlineType: "Bottom" } : {}), ...(char.strike ? { strikethrough: true } : {}),
  ...(char.sup ? { superscript: true } : char.sub ? { subscript: true } : {}), ...(char.color && char.color !== "#000000" ? { textColor: char.color } : {}), ...(char.shade ? { shadeColor: char.shade } : {}),
  ...(char.ratio !== 100 ? { ratios: Array<number>(7).fill(Math.round(Math.min(200, Math.max(50, char.ratio)))) } : {}),
  ...(char.spacing && char.size ? { spacings: Array<number>(7).fill(Math.round(Math.min(50, Math.max(-50, (char.spacing / char.size) * 100)))) } : {}), ...(char.dot ? { emphasisDot: 1 } : {}),
});

/** The type and size of a picture, from its first bytes. */
export function pictureOf(bytes: Uint8Array): { extension: string; width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const starts = (...codes: number[]) => codes.every((code, index) => bytes[index] === code);
  if (bytes.length < 26) return null;
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { extension: "png", width: view.getUint32(16), height: view.getUint32(20) };
  if (starts(0x47, 0x49, 0x46)) return { extension: "gif", width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (starts(0x42, 0x4d)) return { extension: "bmp", width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) };
  if (starts(0xd7, 0xcd, 0xc6, 0x9a)) return { extension: "wmf", width: 0, height: 0 };
  if (starts(1, 0, 0, 0) && bytes.length > 44 && view.getUint32(40, true) === 0x464d4520) return { extension: "emf", width: 0, height: 0 };
  if (starts(0xff, 0xd8)) {
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xff) { at++; continue; }
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { extension: "jpg", width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      at += marker === 0xff ? 1 : marker === 1 || (marker >= 0xd0 && marker <= 0xd9) ? 2 : 2 + view.getUint16(at + 2);
    }
    return { extension: "jpg", width: 0, height: 0 };
  }
  return null;
}

const plain = (blocks: Block[]): string => blocks.map((block) => (block.kind === "para" ? block.inlines.map((one) => (one.kind === "text" ? one.text : one.kind === "equation" ? one.script : "")).join("") : block.cells.map((cell) => plain(cell.blocks)).join("\t"))).join("\n");

export const sizeOf = (blocks: Block[]): number => blocks.reduce((sum, block) => sum + (block.kind === "para" ? 1 : block.cells.reduce((all, cell) => all + 1 + sizeOf(cell.blocks), 1)), 0);
/** The work of the writer goes in steps, so that a page can show how far it is and stop it. */
type Steps<T = void> = Generator<void, T>;

/** Stands in a header for a picture, which the engine cannot put there. */
const SPOT = (index: number) => `\ue0f0${index}\ue0f1`;

class Writer {
  lost = 0;
  /** How many paragraphs, cells and tables are written. */
  written = 0;
  /** Pictures of headers and footers. */
  readonly banners: { picture: Exclude<Inline, { kind: "text" | "page" | "equation" | "note" }>; room: number }[] = [];
  private numberings = new Map<string, number>();
  private memosDone = new Set<number>();
  private headings: Map<number, number>;
  private doc: Doc;
  private model: Model;
  /** Whether headings take the outline styles of the document, or only look like headings. */
  private outline: boolean;
  constructor(doc: Doc, model: Model, outline: boolean) {
    this.doc = doc;
    this.model = model;
    this.outline = outline;
    this.headings = new Map(doc.styles().flatMap(({ id, name, englishName }) => { const level = /^(?:개요|Outline) (\d+)$/.exec(name) ?? /^Outline (\d+)$/.exec(englishName); return level ? [[Number(level[1]), id] as const] : []; }));
  }

  /** Writes blocks in front of paragraph `p`. Without `keep`, the last one goes into that paragraph itself, which has to be empty. Returns the place behind them. */
  *write(ctx: Ctx, p: number, blocks: Block[], room: number, keep: boolean): Steps<number> {
    for (const [index, block] of blocks.entries()) {
      if (keep || index < blocks.length - 1) this.doc.split({ ctx, p, o: 0 });
      const before = this.doc.paraCount(ctx);
      const { headType } = this.doc.paraProps(ctx, p);
      if (headType && headType !== "None") { this.doc.applyStyle(ctx, p, 0); this.doc.formatPara(ctx, p, { headType: "None", numberingId: 0 }); }
      if (block.kind === "para") this.para(ctx, p, block);
      else yield* this.table(ctx, p, block, room);
      p += 1 + this.doc.paraCount(ctx) - before;
      this.written++;
      yield;
    }
    return p;
  }

  private listId(list: string): number {
    const known = this.numberings.get(list);
    if (known !== undefined) return known;
    const found = this.model.lists.get(list);
    const levels = Array.from({ length: 7 }, (_, level) => found?.levels[level] ?? { format: "DIGIT", text: `^${level + 1}.`, start: 1 });
    const id = found?.bullet ? this.doc.raw.ensureDefaultBullet([...found.bullet][0] ?? "●") : this.doc.raw.createNumbering(J({ levelFormats: levels.map(({ text }) => (text ? `${text.trimEnd()} ` : "")), numberFormats: levels.map(({ format }) => Math.max(0, FORMATS.indexOf(format))), startNumber: levels[0].start }));
    this.numberings.set(list, id);
    return id;
  }

  private para(ctx: Ctx, p: number, para: Para) {
    const { doc } = this;
    const style = para.outline && this.outline ? this.headings.get(para.outline) : undefined;
    if (style !== undefined) doc.applyStyle(ctx, p, style);
    const props: ParaProps = {
      alignment: ALIGNS[para.align] ?? "justify", marginLeft: raw2(para.left), marginRight: raw2(para.right), indent: raw2(para.first), spacingBefore: raw2(para.before), spacingAfter: raw2(para.after),
      ...(para.line.value ? { lineSpacingType: para.line.exact ? "Fixed" : "Percent", lineSpacing: para.line.exact ? raw2(para.line.value) : Math.round(para.line.value) } : {}),
      ...(para.wrap ? { koreanBreakUnit: para.wrap === "word" ? 0 : 1 } : {}),
      ...(para.keepNext ? { keepWithNext: true } : {}), ...(para.breakBefore ? { pageBreakBefore: true } : {}),
      ...(para.head && !para.outline ? { headType: para.head.kind === "bullet" ? "Bullet" : "Number", numberingId: this.listId(para.head.list), paraLevel: Math.min(6, para.head.level) } : {}),
      ...(para.box ? { borderLeft: lineOf(para.box.left), borderRight: lineOf(para.box.right), borderTop: lineOf(para.box.top), borderBottom: lineOf(para.box.bottom), fillType: para.box.fill ? "solid" : "none", fillColor: para.box.fill || "#ffffff" } : {}),
    };
    doc.formatPara(ctx, p, props);
    const look = charProps(para.char);
    if (!para.inlines.length && Object.keys(look).length) doc.formatChars({ ctx, a: { p, o: 0 }, b: { p, o: 0 } }, look);
    this.inlines({ ctx, p, o: 0 }, para.inlines);
  }

  /** Returns the place behind what was written. */
  inlines({ ctx, p, o }: Pos, list: Inline[]): Pos {
    const { doc } = this;
    const { raw } = doc;
    let text = "", at = o;
    const runs: { from: number; to: number; char: Char; link: string; memos: number[] }[] = [];
    const objects: { at: number; one: Exclude<Inline, { kind: "text" | "page" }> }[] = [];
    const say = (piece: string, char?: Char, link = "", memos: number[] = []) => {
      piece = piece.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffc]/g, "");
      const from = at;
      at += length(piece);
      text += piece;
      if (char && at > from) runs.push({ from, to: at, char, link: safeLink(link), memos });
    };
    for (const one of list) {
      if (one.kind === "text") say(one.text, one.char, one.link, one.memos);
      else if (one.kind === "page") continue;
      // Only the body and cells can hold these.
      else if (one.kind === "equation" && ctx.t !== "body" && ctx.t !== "cell") say(one.script);
      else if (one.kind === "note" && ctx.t !== "body" && ctx.t !== "cell") say(` (${plain(one.blocks).trim().replace(/\s*\n\s*/g, " ")})`);
      else objects.push({ at, one });
    }
    if (text) doc.insert({ ctx, p, o }, text);
    // Neighbours that look the same are formatted together.
    for (let index = 0; index < runs.length;) {
      const { from, char } = runs[index];
      const look = charProps(char), key = J(look);
      let { to } = runs[index++];
      while (index < runs.length && runs[index].from === to && J(charProps(runs[index].char)) === key) to = runs[index++].to;
      if (key !== "{}") doc.formatChars({ ctx, a: { p, o: from }, b: { p, o: to } }, look);
    }
    const target = { section: ctx.sec, para: ctx.t === "cell" ? ctx.para : p, cellPath: ctx.t === "cell" ? ctx.path.map((step, index) => [step.controlIndex, step.cellIndex, index === ctx.path.length - 1 ? p : step.cellParaIndex]) : [] };
    const spans = <K,>(key: (run: (typeof runs)[number]) => K | undefined) => runs.reduce<{ from: number; to: number; key: K }[]>((all, run) => {
      const value = key(run), last = all[all.length - 1];
      if (value === undefined) return all;
      if (last && last.key === value && last.to === run.from) last.to = run.to;
      else all.push({ from: run.from, to: run.to, key: value });
      return all;
    }, []);
    for (const { from, to, key: uri } of spans((run) => run.link || undefined)) {
      try { raw.insertHyperlinkEx(J({ target, start: doc.toText(ctx, p, from), end: doc.toText(ctx, p, to), uri })); } catch (error) { console.warn(error); }
    }
    for (const id of new Set(runs.flatMap(({ memos }) => memos))) {
      const memo = this.model.memos.find((one) => one.id === id), marked = runs.filter(({ memos }) => memos.includes(id));
      if (!memo || this.memosDone.has(id)) continue;
      this.memosDone.add(id);
      const json = J({ author: memo.author, text: memo.text }), from = doc.toText(ctx, p, marked[0].from), to = doc.toText(ctx, p, marked[marked.length - 1].to);
      try { done(ctx.t === "cell" ? raw.insertMemoByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), from, to, json) : raw.insertMemo(ctx.sec, p, from, to, json)); } catch { this.lost++; }
    }
    // From the end on, so that the places of the earlier ones stay the same.
    for (const { at: place, one } of objects.reverse()) {
      try { if (this.object({ ctx, p, o: place }, one)) at++; else this.lost++; } catch (error) { console.warn(error); this.lost++; }
    }
    return { ctx, p, o: Math.min(at, doc.paraLength(ctx, p)) };
  }

  private object({ ctx, p, o }: Pos, one: Exclude<Inline, { kind: "text" | "page" }>): boolean {
    const { raw } = this.doc;
    if (one.kind === "equation") {
      const color = one.color || "#000000";
      this.doc.insertEquation({ ctx, p, o }, one.script, hu(one.size || 10), parseInt(color.slice(5, 7) + color.slice(3, 5) + color.slice(1, 3), 16));
      return true;
    }
    if (one.kind === "note") {
      this.doc.insertNote({ ctx, p, o }, one.end, plain(one.blocks).trim());
      return true;
    }
    const kind = pictureOf(one.bytes);
    if (!kind) return false;
    const natural = { width: kind.width || Math.round((one.width * 4) / 3) || 100, height: kind.height || Math.round((one.height * 4) / 3) || 100 };
    let width = one.width || natural.width * 0.75, height = one.height || (width * natural.height) / natural.width;
    const scale = Math.min(1, this.room / hu(width), 60_000 / hu(height));
    [width, height] = [Math.max(100, Math.round(hu(width) * scale)), Math.max(100, Math.round(hu(height) * scale))];
    if (ctx.t === "body") {
      const { paraIdx, controlIdx } = done(raw.insertPictureEx(J({ sectionIdx: ctx.sec, paraIdx: p, charOffset: o, width, height, naturalWidthPx: natural.width, naturalHeightPx: natural.height, extension: kind.extension, description: one.alt }), one.bytes));
      done(raw.setPictureProperties(ctx.sec, paraIdx ?? p, controlIdx ?? 0, J({ treatAsChar: true })));
    } else if (ctx.t === "cell") {
      const path = pathOf(ctx.path, p);
      const { controlIdx } = done(raw.insertPictureInCell(ctx.sec, ctx.para, o, path, one.bytes, width, height, natural.width, natural.height, kind.extension, one.alt));
      done(raw.setCellPicturePropertiesByPath(ctx.sec, ctx.para, path, controlIdx ?? 0, J({ treatAsChar: true })));
    } else return false;
    return true;
  }
  private room = 42_000;

  private *table(ctx: Ctx, p: number, table: Table, room: number): Steps {
    const { doc } = this;
    const writer = this;
    const { raw } = doc;
    const cells = table.cells.filter(({ row, col, rows, cols }) => row >= 0 && col >= 0 && row + rows <= table.rows && col + cols <= table.cols);
    if (!cells.length || table.rows * table.cols > MOST_CELLS || (ctx.t !== "body" && ctx.t !== "cell")) {
      if (cells.length) doc.insert({ ctx, p, o: 0 }, plain([table]).slice(0, 100_000).replace(/\n/g, " "));
      this.written += sizeOf([table]) - 1;
      return;
    }
    // Cells that span columns say little about the single ones, so those come last.
    const widths = Array<number>(table.cols).fill(0);
    for (const cell of [...cells].sort((a, b) => a.cols - b.cols)) {
      const open = widths.slice(cell.col, cell.col + cell.cols).filter((width) => !width).length;
      const left = cell.width - widths.slice(cell.col, cell.col + cell.cols).reduce((sum, one) => sum + one, 0);
      if (open && left > 0) for (let col = cell.col; col < cell.col + cell.cols; col++) widths[col] ||= left / open;
    }
    const known = widths.filter(Boolean);
    const usual = known.length ? known.reduce((sum, one) => sum + one, 0) / known.length : room / 100 / table.cols;
    const all = widths.reduce((sum, one) => sum + (one || usual), 0);
    const scale = Math.min(1, room / hu(all));
    const colWidths = widths.map((width) => Math.max(200, Math.round(hu(width || usual) * scale)));
    const rowHeights = Array.from({ length: table.rows }, (_, row) => Math.max(282, ...cells.filter((cell) => cell.row === row && cell.rows === 1).map(({ height }) => Math.min(60_000, hu(height)))));
    // Both cells at an edge have a say in it, and the last one written would win.
    const owner = new Map<number, Box>();
    for (const { row, col, rows, cols, box } of cells) for (let r = row; r < row + rows; r++) for (let c = col; c < col + cols; c++) owner.set(r * table.cols + c, box);
    const beside = (row: number, col: number) => (row < 0 || col < 0 || row >= table.rows || col >= table.cols ? undefined : owner.get(row * table.cols + col));
    const outer = this.room;

    /** Makes the rows from `start` on as a table in paragraph `at`. */
    const make = function* (at: number, start: number, rowCount: number): Steps<TableRef> {
      const options = { rowCount, colCount: table.cols, colWidths, rowHeights: rowHeights.slice(start, start + rowCount) };
      let ref: TableRef;
      if (ctx.t === "body") {
        const { paraIdx, controlIdx } = done(raw.createTableEx(J({ sectionIdx: ctx.sec, paraIdx: at, charOffset: 0, ...options })));
        ref = { sec: ctx.sec, para: paraIdx ?? at, path: [{ controlIndex: controlIdx ?? 0, cellIndex: 0, cellParaIndex: 0 }] };
      } else {
        const { cellPath } = done(raw.createTableInCellByPath(ctx.sec, (ctx as Ctx & { t: "cell" }).para, pathOf((ctx as Ctx & { t: "cell" }).path, at), 0, J(options))) as { cellPath: TableRef["path"] };
        ref = { sec: ctx.sec, para: (ctx as Ctx & { t: "cell" }).para, path: cellPath };
      }
      const path = J(ref.path);
      for (const { row, col, rows, cols, blocks, box, valign, header } of cells) {
        if (row < start || row >= start + rowCount) continue;
        const index = (row - start) * table.cols + col;
        writer.room = Math.max(500, colWidths.slice(col, col + cols).reduce((sum, one) => sum + one, 0) - 1020);
        if (blocks.length) yield* writer.write(doc.cellCtx(ref, index), 0, blocks, writer.room, false);
        writer.written++;
        done(raw.setCellPropertiesByPath(ref.sec, ref.para, path, index, J({
          borderLeft: lineOf(box.left ?? beside(row, col - 1)?.right ?? null), borderRight: lineOf(box.right ?? beside(row, col + cols)?.left ?? null), borderTop: lineOf(box.top ?? beside(row - 1, col)?.bottom ?? null), borderBottom: lineOf(box.bottom ?? beside(row + rows, col)?.top ?? null),
          ...(box.fill ? { fillType: "solid", fillColor: box.fill, patternColor: "#000000", patternType: -1 } : {}), verticalAlign: valign === "CENTER" ? 1 : valign === "BOTTOM" ? 2 : 0, isHeader: header,
        })));
      }
      yield* merge(ref, start, (row, rows) => row >= start && row + rows <= start + rowCount);
      return ref;
    };
    const wide = cells.filter(({ rows, cols }) => rows > 1 || cols > 1).sort((a, b) => b.row - a.row || b.col - a.col);
    const merge = function* (ref: TableRef, start: number, fits: (row: number, rows: number) => boolean): Steps {
      for (const { row, col, rows, cols } of wide) if (fits(row, rows)) yield void done(raw.mergeTableCellsByPath(ref.sec, ref.para, J(ref.path), row - start, col, row - start + rows - 1, col + cols - 1));
    };

    // Each call takes longer the more cells a table has, so a long one is made in pieces that are joined at the end.
    const step = ctx.t === "body" && table.rows * table.cols > PIECE * 2 ? Math.max(1, Math.ceil(PIECE / table.cols)) : table.rows;
    const before = doc.paraCount(ctx);
    const ref = yield* make(p, 0, Math.min(step, table.rows));
    if (ctx.t === "body") done(raw.setTablePropertiesByPath(ref.sec, ref.para, J(ref.path), J({ pageBreak: 1, repeatHeader: cells.some(({ header }) => header), ...(table.gap ? { outerTop: hu(table.gap), outerBottom: hu(table.gap) } : {}), ...(table.align === "CENTER" ? { horzAlign: "Center" } : table.align === "RIGHT" ? { horzAlign: "Right" } : {}) })));
    let pieces = 1;
    for (let start = step; start < table.rows; start += step) yield* make(p + pieces++, start, Math.min(step, table.rows - start));
    for (let index = 1; index < pieces; index++) yield void done(raw.mergeTableWithNextByPath(ref.sec, ref.para, J(ref.path)));
    if (pieces > 1) yield* merge(ref, 0, (row, rows) => Math.floor(row / step) !== Math.floor((row + rows - 1) / step));
    this.room = outer;
    // The engine leaves an empty paragraph behind the table. It is only needed where nothing else follows.
    for (let extra = doc.paraCount(ctx) - before; extra > 0; extra--) if (p + 2 < doc.paraCount(ctx)) doc.merge(ctx, p + 1);
  }

  *section(sec: number, section: Section, last: boolean): Steps {
    const { raw } = this.doc;
    const wide = section.width > section.height;
    const { left, right, top, bottom } = section.margin;
    // As in Word, tall pictures move the text down.
    const tall = (bands: Section["headers"]) => Math.min(section.height / 4, Math.max(0, ...bands.flatMap(({ blocks }) => bandParas(blocks)).flatMap(({ inlines }) => inlines).map((one) => (one.kind === "image" ? one.height + 4 : 0))));
    const header = Math.max(section.margin.header, tall(section.headers)), footer = Math.max(section.margin.footer, tall(section.footers));
    const page = JSON.parse(raw.getPageDef(sec)) as Record<string, unknown>;
    done(raw.setPageDef(sec, J({ ...page, width: hu(wide ? section.height : section.width), height: hu(wide ? section.width : section.height), landscape: wide, marginLeft: hu(left), marginRight: hu(right), marginTop: hu(top), marginBottom: hu(bottom), marginHeader: hu(header), marginFooter: hu(footer), marginGutter: 0 })));
    const columns = Math.min(10, Math.max(1, section.columns));
    if (columns > 1 || sec > 0) done(raw.setColumnDef(sec, columns, 0, 1, hu(section.gap)));
    this.room = Math.max(5000, hu((section.width - left - right - section.gap * (columns - 1)) / columns));
    for (const [bands, isHeader] of [[section.headers, true], [section.footers, false]] as const) {
      for (const { apply, blocks } of bands) try { this.band({ t: "hf", sec, header: isHeader, apply: apply === "EVEN" ? 1 : apply === "ODD" ? 2 : 0 }, blocks); } catch (error) { console.warn(error); this.lost++; }
    }
    const end = yield* this.write({ t: "body", sec }, 0, section.blocks, this.room, !last);
    if (!last) done(raw.splitSection(sec, end, 0));
  }
  private band(ctx: Ctx & { t: "hf" }, blocks: Block[]) {
    const paras = bandParas(blocks);
    if (!paras.some(({ inlines }) => inlines.length)) return;
    const { raw } = this.doc;
    done(raw.createHeaderFooter(ctx.sec, ctx.header, ctx.apply));
    paras.forEach((para, p) => {
      if (p) this.doc.split({ ctx, p: p - 1, o: this.doc.paraLength(ctx, p - 1) });
      let o = 0;
      for (const one of para.inlines) {
        if (one.kind === "page") done(raw.insertFieldInHf(ctx.sec, ctx.header, ctx.apply, p, o++, 1));
        else if (one.kind === "text" && one.text) {
          const to = this.doc.insert({ ctx, p, o }, one.text.replace(/\n/g, " ")).o;
          const look = charProps(one.char);
          if (Object.keys(look).length) this.doc.formatChars({ ctx, a: { p, o }, b: { p, o: to } }, look);
          o = to;
        } else if (one.kind === "image" && pictureOf(one.bytes)) o = this.doc.insert({ ctx, p, o }, SPOT(this.banners.push({ picture: one, room: this.room }) - 1)).o;
        else if (one.kind !== "text") this.lost++;
      }
      this.doc.formatPara(ctx, p, { alignment: ALIGNS[para.align] ?? "justify" });
    });
  }
  setRoom(room: number) { this.room = room; }
  /** Puts a picture of a header at the end of the body, from where `moveBanners` takes it. */
  banner(index: number) {
    const { picture, room } = this.banners[index], ctx: Ctx = { t: "body", sec: 0 }, p = this.doc.paraCount(ctx) - 1;
    this.room = room;
    this.object({ ctx, p, o: this.doc.paraLength(ctx, p) }, { ...picture, alt: SPOT(index) + picture.alt });
  }
}
/** Headers cannot hold tables, so the cells follow one another. */
function bandParas(blocks: Block[]): Para[] { return blocks.flatMap((block) => (block.kind === "para" ? [block] : block.cells.flatMap((cell) => bandParas(cell.blocks)))); }

/** Moves the pictures at the end of the body to their places in headers and footers, in the file itself. */
function moveBanners(bytes: Uint8Array, count: number): Uint8Array {
  const files = unzipSync(bytes), names = Object.keys(files).filter((name) => /^Contents\/section\d+\.xml$/.test(name));
  const texts = new Map(names.map((name) => [name, strFromU8(files[name])]));
  const pictures = new Map<string, string>(), first = "Contents/section0.xml";
  texts.set(first, texts.get(first)!.replace(/<hp:pic [\s\S]*?<\/hp:pic>/g, (picture) => {
    const spot = /\ue0f0\d+\ue0f1/.exec(picture)?.[0];
    if (!spot) return picture;
    pictures.set(spot, picture.replace(spot, ""));
    return "";
  }));
  for (const [name, text] of texts) {
    let next = text;
    for (let index = 0; index < count; index++) next = next.replaceAll(SPOT(index), () => `</hp:t>${pictures.get(SPOT(index)) ?? ""}<hp:t>`);
    // The stored lines are those from before the move.
    files[name] = strToU8(next.replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g, ""));
  }
  const { mimetype, ...rest } = files;
  return zipSync({ mimetype: [mimetype, { level: 0 }], ...rest });
}

/** Headings keep their level, but show no numbers besides those in their text. */
function hideOutlineNumbers(raw: HwpDocument) {
  const { outlineNumberingId } = JSON.parse(raw.getSectionDef(0)) as { outlineNumberingId?: number };
  if (outlineNumberingId) raw.setNumbering(outlineNumberingId, J({ levels: Array.from({ length: 10 }, () => ({ format: "", numberFormat: 0, start: 1, align: 0, useInstWidth: false, autoIndent: false, widthAdjust: 0, textOffset: 0, charShape: null })) }));
}

/** A new document with the content of the model. Each step tells which part of it is done. */
function* build(model: Model, title: string): Generator<number, { raw: HwpDocument; lost: number }> {
  let raw = HwpDocument.createEmpty(), usable = true, whole = false;
  try {
    raw.createBlankDocument();
    raw.setDocumentSummary(J({ title, author: "", lastSavedBy: "" }));
    hideOutlineNumbers(raw);
    const writer = new Writer(new Doc(raw), model, true);
    const all = Math.max(1, model.sections.reduce((sum, { blocks }) => sum + sizeOf(blocks), 0));
    raw.beginBatch();
    for (const [index, section] of model.sections.entries()) for (const _ of writer.section(index, section, index === model.sections.length - 1)) yield Math.min(1, writer.written / all);
    writer.banners.forEach((_, index) => writer.banner(index));
    raw.endBatch();
    if (writer.banners.length) {
      const moved = new HwpDocument(moveBanners(raw.exportHwpx(), writer.banners.length));
      raw.free();
      raw = moved;
    }
    whole = true;
    return { raw, lost: model.lost + writer.lost };
  } catch (error) {
    usable = !(error instanceof WebAssembly.RuntimeError);
    throw error;
  } finally {
    // Also reached when the work is stopped between two steps.
    if (!whole && usable) raw.free();
  }
}
export function buildDocument(model: Model, title = ""): { raw: HwpDocument; lost: number } {
  const steps = build(model, title);
  for (;;) { const { done: over, value } = steps.next(); if (over) return value; }
}
/** Runs steps with pauses, in which the page can draw and take clicks. `turn` stands around each step. Returns null after a stop. */
export async function inSteps<T>(steps: Generator<number, T>, progress: (part: number) => void, stopped: () => boolean, turn = <R>(step: () => R) => step()): Promise<T | null> {
  const { port1, port2 } = new MessageChannel();
  // Unlike timers, messages are not held back while the page is in the background.
  const pause = () => new Promise<void>((resolve) => { port1.onmessage = () => resolve(); port2.postMessage(0); });
  try {
    for (let from = performance.now(); ;) {
      const { done: over, value } = turn(() => steps.next());
      if (over) return value;
      if (performance.now() - from < 60) continue;
      progress(value);
      await pause();
      if (stopped()) { turn(() => steps.return(null as never)); return null; }
      from = performance.now();
    }
  } finally { port1.close(); }
}
export const buildInSteps = (model: Model, title: string, progress: (part: number) => void, stopped: () => boolean) => inSteps(build(model, title), progress, stopped);

const NUMBERED = /^\s*(?:제?\s*\d+(?:[.\-]\d+)*[.)장절]?|[가-하][.)]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩIVX]+[.)])\s/;
/** The width at a place that tables and pictures can take. */
function roomAt(doc: Doc, ctx: Ctx): number {
  if (ctx.t === "cell") {
    const table = doc.tableAt(ctx), cell = table && doc.cells(table).find(({ cellIdx }) => cellIdx === table.cell);
    return Math.max(1000, (cell?.w ?? 200) * 75 - 1020);
  }
  const page = JSON.parse(doc.raw.getPageDef(ctx.sec)) as { width: number; height: number; landscape: boolean; marginLeft: number; marginRight: number };
  const { columnCount = 1, spacing = 0 } = JSON.parse(doc.raw.getColumnDef(ctx.sec)) as { columnCount?: number; spacing?: number };
  return Math.max(2000, ((page.landscape ? Math.max(page.width, page.height) : page.width) - page.marginLeft - page.marginRight - spacing * (columnCount - 1)) / Math.max(1, columnCount));
}
export const roomInPoints = (doc: Doc, ctx: Ctx) => roomAt(doc, ctx) / 100;
export type Inserted = { end: Pos; lost: number };
/** Puts the content at the caret, and returns the place behind it. Runs inside a change of the editor. */
export const insertModel = (doc: Doc, pos: Pos, model: Model): Inserted => { const steps = insertSteps(doc, pos, model); for (;;) { const { done: over, value } = steps.next(); if (over) return value; } };
/** The same in steps, each of which tells which part is done. */
export function* insertSteps(doc: Doc, pos: Pos, model: Model): Generator<number, Inserted> {
  const blocks = model.sections.flatMap((section) => section.blocks);
  const { ctx } = pos;
  if (ctx.t !== "body" && ctx.t !== "cell") return { end: doc.insert(pos, plain(blocks).replace(/\s*\n\s*/g, " ")), lost: 0 };
  // In a document without headings, new ones look as they did: the outline adds no numbers. Among other
  // headings they are counted along, unless they bring numbers of their own.
  const headings = blocks.filter((block): block is Para => block.kind === "para" && block.outline > 0);
  const numbered = headings.some((para) => NUMBERED.test(plain([para])));
  let outline = true;
  if (headings.length) {
    if (doc.outline().length) outline = !numbered;
    else hideOutlineNumbers(doc.raw);
  }
  const writer = new Writer(doc, model, outline);
  const room = roomAt(doc, ctx), size = Math.max(1, sizeOf(blocks));
  writer.setRoom(room);
  const place = function* (): Generator<number, Pos> {
    const [only] = blocks;
    // A piece of a line stays in the line.
    if (blocks.length === 1 && only.kind === "para" && !only.outline && !only.head && !only.box) return writer.inlines(pos, only.inlines);
    let { p } = pos;
    const length = doc.paraLength(ctx, p), empty = length === 0;
    if (pos.o > 0) { p = doc.split(pos).p; }
    const steps = writer.write(ctx, p, blocks, room, true);
    let after = p;
    for (;;) { const { done: over, value } = steps.next(); if (over) { after = value as number; break; } yield Math.min(1, writer.written / size); }
    // The paragraph that was left behind goes, unless it holds text or stands behind a table.
    const tail = blocks[blocks.length - 1];
    if ((empty || pos.o === length) && tail?.kind === "para" && doc.paraLength(ctx, after) === 0) return doc.merge(ctx, after);
    return { ctx, p: after, o: 0 };
  };
  doc.raw.beginBatch();
  let end: Pos;
  try { end = yield* place(); } finally { doc.raw.endBatch(); }
  // Rows keep the height that they had while they were filled, until the section is laid out anew.
  if (blocks.some(({ kind }) => kind === "table")) doc.layOut(ctx.sec);
  return { end, lost: model.lost + writer.lost };
}
