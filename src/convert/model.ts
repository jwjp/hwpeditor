import { unzipSync } from "fflate";
import { all, child, elements, parseXml, textOf, type Node } from "./xml.ts";

// A document as other formats see it. Lengths are in points unless the name says otherwise.

export interface Char { font: string; latin: string; size: number; bold: boolean; italic: boolean; underline: boolean; strike: boolean; sup: boolean; sub: boolean; color: string; shade: string; ratio: number; spacing: number; dot: boolean }
export interface Edge { width: number; color: string; style: string }
export interface Box { left: Edge | null; right: Edge | null; top: Edge | null; bottom: Edge | null; fill: string }
export type Inline =
  | { kind: "text"; text: string; char: Char; link?: string; memos?: number[] }
  | { kind: "image"; name: string; bytes: Uint8Array; width: number; height: number; alt: string }
  | { kind: "equation"; script: string; size: number; color: string; width: number; height: number }
  | { kind: "note"; end: boolean; id: number; blocks: Block[] }
  | { kind: "page" };
export interface Head { kind: "bullet" | "number"; list: string; level: number; label: string }
export interface Para {
  kind: "para"; inlines: Inline[]; char: Char; align: string; left: number; right: number; first: number; before: number; after: number;
  line: { exact: boolean; value: number }; outline: number; head: Head | null; breakBefore: boolean; box: Box | null; keepNext: boolean;
  /** Whether lines end between words or between any two letters, where the source tells. */
  wrap?: "word" | "char";
}
export interface TableCell { row: number; col: number; rows: number; cols: number; width: number; height: number; blocks: Block[]; box: Box; valign: string; header: boolean }
export interface Table { kind: "table"; rows: number; cols: number; cells: TableCell[]; align: string; framed: boolean;
  /** Space above and below, where it is not the usual one. */
  gap?: number }
export type Block = Para | Table;
export interface Band { apply: "BOTH" | "EVEN" | "ODD"; blocks: Block[] }
export interface Section { width: number; height: number; margin: Record<"left" | "right" | "top" | "bottom" | "header" | "footer", number>; columns: number; gap: number; blocks: Block[]; headers: Band[]; footers: Band[] }
export interface Level { format: string; text: string; start: number }
export interface Memo { id: number; author: string; date: string; text: string }
export interface Model { sections: Section[]; lists: Map<string, { bullet: string | null; levels: Level[] }>; memos: Memo[]; lost: number }

/** Text without a look of its own: it takes that of the place where it is put. */
export const plainChar: Char = { font: "", latin: "", size: 0, bold: false, italic: false, underline: false, strike: false, sup: false, sub: false, color: "", shade: "", ratio: 100, spacing: 0, dot: false };
export const makePara = (inlines: Inline[], more: Partial<Para> = {}): Para => ({ kind: "para", inlines, char: plainChar, align: "JUSTIFY", left: 0, right: 0, first: 0, before: 0, after: 0, line: { exact: false, value: 0 }, outline: 0, head: null, breakBefore: false, box: null, keepNext: false, ...more });
export const makeText = (text: string, char: Char = plainChar, link?: string): Inline => ({ kind: "text", text, char, link });
export const makeSection = (blocks: Block[] = []): Section => ({ width: 595, height: 842, margin: { left: 85, right: 85, top: 57, bottom: 42, header: 42, footer: 42 }, columns: 1, gap: 0, blocks, headers: [], footers: [] });
export const edgeOf = (color: string, width = 0.34): Edge => ({ width, color, style: "SOLID" });
const LINE = edgeOf("#000000");
export const GRID: Box = { left: LINE, right: LINE, top: LINE, bottom: LINE, fill: "" };
/** Sizes of headings where the source names none. */
export const HEADINGS = [18, 15, 13, 12, 11, 10.5];
export const NO_BOX: Box = { left: null, right: null, top: null, bottom: null, fill: "" };
/** A line across the page. */
export const makeRule = (left = 0) => makePara([], { left, char: { ...plainChar, size: 6 }, box: { ...NO_BOX, top: edgeOf("#a9b2bf", 0.5) } });
/** A little space behind tables, where the engine leaves out that of the next paragraph. */
export const spaceTables = (blocks: Block[]) => blocks.flatMap((block, index): Block[] => (block.kind === "table" && index < blocks.length - 1 ? [block, makePara([], { char: { ...plainChar, size: 6 }, line: { exact: false, value: 100 } })] : [block]));
/** Only addresses that open a page, a mail or a call. */
export const safeLink = (url: string) => (/^(https?|mailto|tel|ftp):/i.test(url.trim()) ? url.trim() : "");

const pt = (value: string | undefined) => Number(value ?? 0) / 100;
const color = (value: string | undefined) => (/^#[\da-f]{6}$/i.test(value ?? "") ? value!.toLowerCase() : "");
const yes = (value: string | undefined) => value === "1" || value === "true";

const HANGUL = "가나다라마바사아자차카타파하";
const JAMO = "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ";
const roman = (n: number) => ([[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as [number, string][]).reduce((text, [value, mark]) => { while (n >= value) { text += mark; n -= value; } return text; }, "");
export function numeral(format: string, n: number): string {
  const letter = (from: string) => String.fromCodePoint(from.codePointAt(0)! + ((n - 1) % 26));
  switch (format) {
    case "CIRCLED_DIGIT": return n <= 20 ? String.fromCodePoint(0x245f + n) : `(${n})`;
    case "ROMAN_CAPITAL": return roman(n);
    case "ROMAN_SMALL": return roman(n).toLowerCase();
    case "LATIN_CAPITAL": return letter("A");
    case "LATIN_SMALL": return letter("a");
    case "CIRCLED_LATIN_SMALL": return letter("ⓐ");
    case "CIRCLED_LATIN_CAPITAL": return letter("Ⓐ");
    case "HANGUL_SYLLABLE": return HANGUL[(n - 1) % 14];
    case "CIRCLED_HANGUL_SYLLABLE": return String.fromCodePoint(0x326e + ((n - 1) % 14));
    case "HANGUL_JAMO": return JAMO[(n - 1) % 14];
    case "CIRCLED_HANGUL_JAMO": return String.fromCodePoint(0x3260 + ((n - 1) % 14));
    default: return String(n);
  }
}

/** Reads a HWPX file as the engine writes it. Shapes without text have no counterpart and are counted as lost. */
export function readModel(bytes: Uint8Array): Model {
  const files = unzipSync(bytes);
  const decoder = new TextDecoder();
  const open = (name: string) => parseXml(decoder.decode(files[name] ?? new Uint8Array()));
  const head = open("Contents/header.xml");
  const binaries = new Map(all(open("Contents/content.hpf"), "item").map(({ attrs }) => [attrs.id, attrs.href]));
  const byId = (tag: string) => new Map(all(head, tag).map((node) => [node.attrs.id, node]));

  const fonts = new Map(all(head, "fontface").map((face) => [face.attrs.lang, new Map(elements(face).map(({ attrs }) => [attrs.id, attrs.face]))]));
  const chars = new Map([...byId("charPr")].map(([id, node]): [string, Char] => {
    const get = (tag: string) => child(node, tag)?.attrs;
    const size = pt(node.attrs.height);
    return [id, {
      font: fonts.get("HANGUL")?.get(get("fontRef")?.hangul ?? "") ?? "", latin: fonts.get("LATIN")?.get(get("fontRef")?.latin ?? "") ?? "", size,
      bold: !!get("bold"), italic: !!get("italic"), underline: !["NONE", undefined].includes(get("underline")?.type), strike: !["NONE", "3D", undefined].includes(get("strikeout")?.shape),
      sup: !!get("supscript"), sub: !!get("subscript"), color: color(node.attrs.textColor) || "#000000", shade: color(node.attrs.shadeColor) === "#ffffff" ? "" : color(node.attrs.shadeColor),
      ratio: Number(get("ratio")?.hangul ?? 100), spacing: (Number(get("spacing")?.hangul ?? 0) * size) / 100, dot: !["NONE", undefined].includes(node.attrs.symMark),
    }];
  }));
  const noChar: Char = { font: "", latin: "", size: 10, bold: false, italic: false, underline: false, strike: false, sup: false, sub: false, color: "#000000", shade: "", ratio: 100, spacing: 0, dot: false };
  const boxes = new Map([...byId("borderFill")].map(([id, node]): [string, Box] => {
    const edge = (tag: string): Edge | null => {
      const attrs = child(node, tag)?.attrs;
      return !attrs || attrs.type === "NONE" ? null : { width: (parseFloat(attrs.width) || 0.1) * 2.835, color: color(attrs.color) || "#000000", style: attrs.type };
    };
    const fill = color(all(node, "winBrush")[0]?.attrs.faceColor);
    return [id, { left: edge("leftBorder"), right: edge("rightBorder"), top: edge("topBorder"), bottom: edge("bottomBorder"), fill }];
  }));
  const looks = byId("paraPr");

  const lists: Model["lists"] = new Map();
  for (const [id, node] of byId("numbering")) lists.set(`n${id}`, { bullet: null, levels: elements(node).filter(({ tag }) => tag === "paraHead").map((one) => ({ format: one.attrs.numFormat, text: textOf(one).trim(), start: Number(one.attrs.start || 1) })) });
  for (const [id, node] of byId("bullet")) lists.set(`b${id}`, { bullet: node.attrs.char || "●", levels: [] });
  const counters = new Map<string, number[]>();
  const nextLabel = (list: string, level: number) => {
    const { levels } = lists.get(list)!;
    if (!counters.has(list)) counters.set(list, []);
    const counts = counters.get(list)!;
    counts.length = Math.min(counts.length, level + 1);
    for (let index = 0; index <= level; index++) counts[index] ??= (levels[index]?.start ?? 1) - (index === level ? 1 : 0);
    counts[level]++;
    return (levels[level]?.text ?? "").replace(/\^(\d+)/g, (_, one) => numeral(levels[one - 1]?.format ?? "DIGIT", counts[one - 1] ?? 1));
  };

  const memos: Memo[] = [];
  let lost = 0;
  let notes = 0;
  let outline = "1";
  let section!: Section;

  const plain = (blocks: Block[]) => blocks.map((block) => (block.kind === "para" ? block.inlines.map((one) => (one.kind === "text" ? one.text : "")).join("") : "")).join("\n").trim();
  const readList = (node: Node | undefined): Block[] => elements(node).filter(({ tag }) => tag === "p").flatMap(readPara);

  function readTable(node: Node): Table {
    const cells = elements(node).filter(({ tag }) => tag === "tr").flatMap(elements).filter(({ tag }) => tag === "tc").map((tc): TableCell => {
      const at = child(tc, "cellAddr")!.attrs, span = child(tc, "cellSpan")?.attrs, size = child(tc, "cellSz")?.attrs, list = child(tc, "subList");
      return { row: Number(at.rowAddr), col: Number(at.colAddr), rows: Number(span?.rowSpan ?? 1), cols: Number(span?.colSpan ?? 1), width: pt(size?.width), height: pt(size?.height), blocks: readList(list), box: boxes.get(tc.attrs.borderFillIDRef) ?? NO_BOX, valign: list?.attrs.vertAlign ?? "TOP", header: yes(tc.attrs.header) };
    });
    return { kind: "table", rows: Number(node.attrs.rowCnt), cols: Number(node.attrs.colCnt), cells, align: child(node, "pos")?.attrs.horzAlign ?? "LEFT", framed: false };
  }

  function readPara(p: Node): Block[] {
    const look = looks.get(p.attrs.paraPrIDRef);
    // The measures in the first case are plain; the others are doubled for old programs.
    const spaces = child(child(look, "switch"), "case") ?? look;
    const margin = child(spaces, "margin"), line = child(spaces, "lineSpacing")?.attrs, border = child(look, "border")?.attrs;
    const space = (tag: string) => pt(child(margin, tag)?.attrs.value);
    const heading = child(look, "heading")?.attrs;
    const runs = elements(p).filter(({ tag }) => tag === "run");
    let list: string | null = heading?.type === "BULLET" ? `b${heading.idRef}` : heading?.type === "NUMBER" ? `n${heading.idRef}` : heading?.type === "OUTLINE" ? `n${outline}` : null;
    if (list && !lists.has(list)) list = null;
    const level = Number(heading?.level ?? 0);
    const box = boxes.get(border?.borderFillIDRef ?? "");
    const make = (): Para => ({
      kind: "para", inlines: [], char: chars.get(runs[runs.length - 1]?.attrs.charPrIDRef) ?? noChar, align: child(look, "align")?.attrs.horizontal ?? "JUSTIFY",
      left: space("left"), right: space("right"), first: space("intent"), before: space("prev"), after: space("next"),
      line: { exact: line?.type !== "PERCENT", value: line?.type === "PERCENT" ? Number(line.value) : pt(line?.value) || 160 },
      outline: heading?.type === "OUTLINE" ? level + 1 : 0, head: null, breakBefore: yes(p.attrs.pageBreak) || yes(child(look, "breakSetting")?.attrs.pageBreakBefore),
      box: box && (box.left || box.right || box.top || box.bottom || box.fill) && box.fill !== "#ffffff" ? box : null, keepNext: yes(child(look, "breakSetting")?.attrs.keepWithNext),
    });
    const blocks: Block[] = [];
    let para = make();
    const links: { id: string; to?: string; memo?: number }[] = [];
    const say = (text: string, char: Char) => {
      if (!text) return;
      const link = links.findLast(({ to }) => to)?.to;
      const marked = links.flatMap(({ memo }) => (memo === undefined ? [] : [memo]));
      const last = para.inlines[para.inlines.length - 1];
      if (last?.kind === "text" && last.char === char && last.link === link && (last.memos?.join() ?? "") === marked.join()) last.text += text;
      else para.inlines.push({ kind: "text", text, char, link, memos: marked.length ? marked : undefined });
    };
    // Tables and text boxes stand between paragraphs in other formats.
    const between = (block: Block[]) => {
      if (para.inlines.length) blocks.push(para);
      blocks.push(...block);
      para = make();
      para.breakBefore = false;
    };
    const drawing = (node: Node) => {
      const text = child(node, "drawText");
      const inner = all(node, "pic");
      if (text) {
        const size = child(node, "sz")?.attrs ?? child(node, "curSz")?.attrs;
        const stroke = child(node, "lineShape")?.attrs;
        const edge = !stroke || stroke.style === "NONE" ? null : { width: Math.max(0.5, pt(stroke.width)), color: color(stroke.color) || "#000000", style: "SOLID" };
        between([{ kind: "table", rows: 1, cols: 1, align: "LEFT", framed: true, cells: [{ row: 0, col: 0, rows: 1, cols: 1, width: pt(size?.width), height: pt(size?.height), blocks: readList(child(text, "subList")), box: { left: edge, right: edge, top: edge, bottom: edge, fill: color(all(node, "winBrush")[0]?.attrs.faceColor) }, valign: child(text, "subList")?.attrs.vertAlign ?? "TOP", header: false }] }]);
      } else if (node.tag === "container" && (inner.length || all(node, "drawText").length)) elements(node).forEach((one) => inline(one, noChar));
      else lost++;
    };
    const inline = (node: Node, char: Char) => {
      switch (node.tag) {
        case "t":
          for (const one of node.children) {
            if (typeof one === "string") say(one, char);
            else if (one.tag === "tab") say("\t", char);
            else if (one.tag === "lineBreak") say("\n", char);
            else if (one.tag === "nbSpace" || one.tag === "fwSpace") say("\u00a0", char);
            else if (one.tag === "hyphen") say("-", char);
            else say(textOf(one), char);
          }
          break;
        case "ctrl": elements(node).forEach((one) => inline(one, char)); break;
        case "secPr": {
          const page = child(node, "pagePr"), edges = child(page, "margin")?.attrs ?? {};
          const [a, b] = [pt(page?.attrs.width), pt(page?.attrs.height)];
          // "NARROWLY" is how the format says that the paper is turned.
          [section.width, section.height] = page?.attrs.landscape === "NARROWLY" ? [b, a] : [a, b];
          for (const name of ["left", "right", "top", "bottom", "header", "footer"] as const) section.margin[name] = pt(edges[name]);
          outline = node.attrs.outlineShapeIDRef ?? "1";
          break;
        }
        case "colPr": if (Number(node.attrs.colCount) > section.columns) { section.columns = Number(node.attrs.colCount); section.gap = pt(node.attrs.sameGap); } break;
        case "header": case "footer": (node.tag === "header" ? section.headers : section.footers).push({ apply: (node.attrs.applyPageType as Band["apply"]) ?? "BOTH", blocks: readList(child(node, "subList")) }); break;
        case "pageNum": {
          if (node.attrs.pos === "NONE") break;
          const side = node.attrs.sideChar || "";
          const around = (text: string): Inline[] => (text ? [{ kind: "text", text, char: noChar }] : []);
          const line = { ...make(), left: 0, right: 0, first: 0, before: 0, after: 0, outline: 0, breakBefore: false, box: null, align: /CENTER/.test(node.attrs.pos) ? "CENTER" : /LEFT|INSIDE/.test(node.attrs.pos) ? "LEFT" : "RIGHT", inlines: [...around(side && `${side} `), { kind: "page" } as Inline, ...around(side && ` ${side}`)] };
          pageNumbers.push({ top: /TOP/.test(node.attrs.pos), para: line });
          break;
        }
        case "autoNum": if (node.attrs.numType === "PAGE") para.inlines.push({ kind: "page" }); break;
        case "footNote": case "endNote": para.inlines.push({ kind: "note", end: node.tag === "endNote", id: ++notes, blocks: readList(child(node, "subList")) }); break;
        case "fieldBegin": {
          const parameter = (name: string) => textOf(all(node, "stringParam").find(({ attrs }) => attrs.name === name));
          if (node.attrs.type === "HYPERLINK") links.push({ id: node.attrs.id, to: parameter("Command").replace(/(?<!\\);[\s\S]*$/, "").replace(/\\(.)/g, "$1") });
          else if (node.attrs.type === "MEMO") {
            memos.push({ id: memos.length, author: parameter("Author"), date: parameter("CreateDateTime"), text: plain(readList(child(node, "subList"))) });
            links.push({ id: node.attrs.id, memo: memos.length - 1 });
          }
          break;
        }
        case "fieldEnd": { const at = links.findIndex(({ id }) => id === node.attrs.beginIDRef); if (at >= 0) links.splice(at, 1); break; }
        case "tbl": between([readTable(node)]); break;
        case "pic": {
          const size = child(node, "sz")?.attrs ?? child(node, "curSz")?.attrs;
          const href = binaries.get(child(node, "img")?.attrs.binaryItemIDRef ?? "") ?? "";
          const data = files[href] ?? files[`Contents/${href}`];
          if (data) para.inlines.push({ kind: "image", name: href.replace(/^.*\//, ""), bytes: data, width: pt(size?.width), height: pt(size?.height), alt: textOf(child(node, "shapeComment")).trim() });
          else lost++;
          break;
        }
        case "equation": para.inlines.push({ kind: "equation", script: textOf(child(node, "script")), size: pt(node.attrs.baseUnit), color: color(node.attrs.textColor) || "#000000", width: pt(child(node, "sz")?.attrs.width), height: pt(child(node, "sz")?.attrs.height) }); break;
        case "dutmal": say(`${textOf(child(node, "mainText"))}(${textOf(child(node, "subText"))})`, char); break;
        case "compose": say(node.attrs.composeText ?? "", char); break;
        case "rect": case "ellipse": case "polygon": case "curve": case "arc": case "line": case "connectLine": case "container": case "textart": drawing(node); break;
        case "ole": case "chart": case "video": lost++; break;
      }
    };
    const withCaption = (node: Node, char: Char) => {
      const caption = child(node, "caption");
      const text = caption && readList(child(caption, "subList"));
      if (text && caption.attrs.side === "TOP") between(text);
      inline(node, char);
      if (text && caption.attrs.side !== "TOP") between(text);
    };
    for (const run of runs) elements(run).forEach((node) => withCaption(node, chars.get(run.attrs.charPrIDRef) ?? noChar));
    if (para.inlines.length || !blocks.length) blocks.push(para);
    const first = blocks.find((block): block is Para => block.kind === "para");
    if (list && first) first.head = { kind: list[0] === "b" ? "bullet" : "number", list, level, label: list[0] === "b" ? lists.get(list)!.bullet! : nextLabel(list, level) };
    return blocks;
  }

  let pageNumbers: { top: boolean; para: Para }[] = [];
  const names = Object.keys(files).filter((name) => /^Contents\/section\d+\.xml$/.test(name)).sort((a, b) => Number(/\d+/.exec(a)) - Number(/\d+/.exec(b)));
  const sections = names.map((name) => {
    section = makeSection();
    pageNumbers = [];
    section.blocks = readList(child(open(name), "sec"));
    for (const { top, para } of pageNumbers) {
      const bands = top ? section.headers : section.footers;
      if (!bands.length) bands.push({ apply: "BOTH", blocks: [] });
      bands.forEach(({ blocks }) => blocks.push(para));
    }
    return section;
  });
  return { sections, lists, memos, lost };
}

const paraText = (para: Para) => (para.head?.label ? `${para.head.label} ` : "") + para.inlines.map((one) => (one.kind === "text" ? one.text : one.kind === "equation" ? one.script : "")).join("");
/** The text of the body, one entry for each paragraph. The cells of a table row can share one. */
export function linesOf(model: Model, rows = false): string[] {
  const read = (blocks: Block[]): string[] => blocks.flatMap((block) => {
    if (block.kind === "para") return [paraText(block)];
    if (!rows || block.framed) return block.cells.flatMap((cell) => read(cell.blocks));
    return Array.from({ length: block.rows }, (_, row) => block.cells.filter((cell) => cell.row === row).sort((a, b) => a.col - b.col).map((cell) => read(cell.blocks).join(" ").trim()).join(" │ "));
  });
  return model.sections.flatMap(({ blocks }) => read(blocks));
}
/** All other text: notes, headers, footers and memos. */
export function asideOf(model: Model): string[] {
  const text = (blocks: Block[]): string[] => blocks.flatMap((block) => (block.kind === "para" ? [paraText(block), ...notes([block])] : block.cells.flatMap((cell) => text(cell.blocks))));
  const notes = (blocks: Block[]): string[] => blocks.flatMap((block) => (block.kind === "para" ? block.inlines.flatMap((one) => (one.kind === "note" ? text(one.blocks) : [])) : block.cells.flatMap((cell) => notes(cell.blocks))));
  return [...model.sections.flatMap(({ blocks, headers, footers }) => [...notes(blocks), ...[...headers, ...footers].flatMap((band) => text(band.blocks))]), ...model.memos.map((memo) => memo.text)];
}
