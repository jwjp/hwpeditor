import { Doc } from "./doc.ts";
import type { Heading, ParaProps, Pos } from "./types.ts";

// The table of contents: made from the headings, and made anew from them when it is asked for again.

export interface ContentsOptions { title: string; levels: number; newPage: boolean }
export interface Contents { sec: number; from: number; to: number }

const TITLE = /^(차\s*례|목\s*차|(table of )?contents)$/i;
const ENTRY = /\t\d+$/;
const textAt = (doc: Doc, sec: number, p: number) => doc.raw.getTextRange(sec, p, 0, doc.raw.getParagraphLength(sec, p));

/** The contents that are in the document, from their title to the last line. */
export function findContents(doc: Doc): Contents | null {
  for (let sec = 0; sec < doc.sectionCount; sec++) {
    const count = doc.raw.getParagraphCount(sec);
    for (let from = 0; from < count - 1; from++) {
      if (!TITLE.test(textAt(doc, sec, from).trim())) continue;
      let to = from;
      while (to + 1 < count && ENTRY.test(textAt(doc, sec, to + 1))) to++;
      if (to > from) return { sec, from, to };
    }
  }
  return null;
}

const listed = (doc: Doc, levels: number) => doc.outline().filter(({ level, title }) => level <= levels && title.trim());
const nameOf = ({ number, title }: Heading) => `${number ? `${number} ` : ""}${title.replace(/\s+/g, " ").trim()}`;

/**
 * Writes the contents in front of the paragraph of `pos`, or in the place of the old ones. Returns the
 * place behind them, or null without headings.
 */
export function writeContents(doc: Doc, pos: Pos, { title, levels, newPage }: ContentsOptions): Pos | null {
  const { raw } = doc;
  const headings = listed(doc, levels);
  if (!headings.length) return null;
  const old = findContents(doc);
  const sec = old?.sec ?? pos.ctx.sec;
  const ctx = { t: "body", sec } as const;
  let at = old ? old.from : pos.ctx.t === "body" ? pos.p : "para" in pos.ctx ? pos.ctx.para : 0;
  const { width, height, landscape, marginLeft, marginRight } = JSON.parse(raw.getPageDef(sec)) as { width: number; height: number; landscape: boolean; marginLeft: number; marginRight: number };
  const { columnCount = 1, spacing = 0 } = JSON.parse(raw.getColumnDef(sec)) as { columnCount?: number; spacing?: number };
  const room = ((landscape ? Math.max(width, height) : width) - marginLeft - marginRight - spacing * (columnCount - 1)) / columnCount;
  const styles = new Map(doc.styles().map(({ id, name }) => [name.replace(/\s/g, ""), id]));
  const pageOf = () => { const infos = doc.pages(); return ({ page }: Heading) => infos[page - 1]?.pageNumber ?? page; };

  raw.beginBatch();
  try {
    // The first line stays: it may hold the settings of the section.
    if (old) for (let p = old.to; p > old.from; p--) { doc.remove({ ctx, a: { p, o: 0 }, b: { p, o: doc.paraLength(ctx, p) } }); doc.merge(ctx, p); }
    if (old) doc.remove({ ctx, a: { p: at, o: 0 }, b: { p: at, o: doc.paraLength(ctx, at) } });
    const lines = [title, ...headings.map((one) => `${nameOf(one)}\t0`)];
    lines.forEach((line, index) => {
      if (!old || index < lines.length - 1) doc.split({ ctx, p: at + index, o: 0 });
      const p = at + index, level = index ? headings[index - 1].level : 0;
      const plain: ParaProps = { headType: "None", numberingId: 0, pageBreakBefore: false, borderTop: { type: 0, width: 0, color: "#000000" }, borderBottom: { type: 0, width: 0, color: "#000000" }, borderLeft: { type: 0, width: 0, color: "#000000" }, borderRight: { type: 0, width: 0, color: "#000000" }, fillType: "none" };
      const style = styles.get(index ? `차례${Math.min(3, level)}` : "차례제목") ?? 0;
      doc.applyStyle(ctx, p, style);
      doc.formatPara(ctx, p, index
        ? { ...plain, alignment: "left", marginLeft: 2000 * (level - 1), indent: 0, spacingBefore: 0, spacingAfter: 400, tabStops: [{ position: Math.round(room) * 2, type: 1, fill: 3 }] }
        : { ...plain, alignment: "center", marginLeft: 0, indent: 0, spacingBefore: 0, spacingAfter: 2400, keepWithNext: true });
      doc.insert({ ctx, p, o: 0 }, line);
      doc.formatChars({ ctx, a: { p, o: 0 }, b: { p, o: [...line].length } }, index ? { bold: level === 1, italic: false, textColor: "#000000", fontSize: 1000 } : { bold: true, italic: false, textColor: "#000000", fontSize: 1600 });
    });
    at += lines.length;
    if (!old && newPage && at < doc.paraCount(ctx)) doc.formatPara(ctx, at, { pageBreakBefore: true });
  } finally { raw.endBatch(); }

  // The contents move the headings, and longer numbers could move them again.
  const first = at - headings.length;
  let shown = headings.map(() => "0");
  for (let turn = 0; turn < 3; turn++) {
    const page = pageOf(), now = listed(doc, levels).map((one) => String(page(one)));
    if (now.length !== headings.length || now.every((one, index) => one === shown[index])) break;
    raw.beginBatch();
    try {
      now.forEach((one, index) => {
        if (one === shown[index]) return;
        const p = first + index, end = doc.paraLength(ctx, p);
        doc.insert(doc.remove({ ctx, a: { p, o: end - shown[index].length }, b: { p, o: end } }), one);
      });
    } finally { raw.endBatch(); }
    shown = now;
  }
  return at < doc.paraCount(ctx) ? { ctx, p: at, o: 0 } : { ctx, p: at - 1, o: doc.paraLength(ctx, at - 1) };
}
