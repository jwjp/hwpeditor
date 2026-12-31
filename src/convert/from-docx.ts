import { strFromU8, unzipSync } from "fflate";
import { makePara, makeSection, NO_BOX, numeral, plainChar, safeLink, type Band, type Block, type Box, type Char, type Edge, type Inline, type Level, type Memo, type Model, type Para, type Section, type Table, type TableCell } from "./model.ts";
import { all, child, elements, parseXml, textOf, type Node } from "./xml.ts";

// Reads Word documents. Names stand without their prefix, as `parseXml` leaves them.

/** Files that unpack to more than this are not read. */
const MOST_BYTES = 400_000_000;
const FORMATS: Record<string, string> = {
  decimal: "DIGIT", decimalZero: "DIGIT", decimalEnclosedCircle: "CIRCLED_DIGIT", decimalEnclosedCircleChinese: "CIRCLED_DIGIT", upperRoman: "ROMAN_CAPITAL", lowerRoman: "ROMAN_SMALL", upperLetter: "LATIN_CAPITAL", lowerLetter: "LATIN_SMALL", ganada: "HANGUL_SYLLABLE", chosung: "HANGUL_JAMO",
};
const EDGES: Record<string, string> = { dashed: "DASH", dashSmallGap: "DASH", dotted: "DOT", dotDash: "DASH_DOT", dotDotDash: "DASH_DOT_DOT", double: "DOUBLE_SLIM" };
const HIGHLIGHTS: Record<string, string> = { yellow: "#ffff00", green: "#00ff00", cyan: "#00ffff", magenta: "#ff00ff", blue: "#0000ff", red: "#ff0000", darkBlue: "#000080", darkCyan: "#008080", darkGreen: "#008000", darkMagenta: "#800080", darkRed: "#800000", darkYellow: "#808000", darkGray: "#808080", lightGray: "#c0c0c0", black: "#000000" };
const twips = (value: string | undefined) => Number(value ?? 0) / 20 || 0;
const hex = (value: string | undefined) => (/^[\da-f]{6}$/i.test(value ?? "") ? `#${value!.toLowerCase()}` : "");
const isOn = (node: Node | undefined) => !!node && !["0", "false", "off", "none"].includes(node.attrs.val ?? "1");
const val = (node: Node | undefined, tag: string) => child(node, tag)?.attrs.val;

interface ParaLook { align?: string; left?: number; right?: number; first?: number; before?: number; after?: number; line?: Para["line"]; outline?: number; list?: string; level?: number; keepNext?: boolean; breakBefore?: boolean; box?: Box; wrap?: "word" | "char" }
interface Look { char: Partial<Char>; para: ParaLook }
interface Part { rels: Map<string, { target: string; outside: boolean }> }

export const isDocx = (bytes: Uint8Array) => { try { return Object.keys(unzipSync(bytes, { filter: ({ name }) => name === "word/document.xml" })).length > 0; } catch { return false; } };

export function fromDocx(bytes: Uint8Array): Model {
  let size = 0;
  const files = unzipSync(bytes, { filter: ({ originalSize }) => { size += originalSize; if (size > MOST_BYTES) throw new Error("The file is too large"); return true; } });
  const open = (name: string) => parseXml(files[name] ? strFromU8(files[name]) : "");
  const relsOf = (name: string): Part => ({ rels: new Map(all(open(`word/_rels/${name}.rels`), "Relationship").map(({ attrs }) => [attrs.Id, { target: attrs.Target ?? "", outside: attrs.TargetMode === "External" }])) });
  const main = relsOf("document.xml");
  const pathOf = (target: string) => (target[0] === "/" ? target.slice(1) : `word/${target}`).replace(/[^/]+\/\.\.\//g, "").replace(/\/\.\//g, "/");

  // Fonts of the theme are named by their role.
  const theme = open("word/theme/theme1.xml");
  const themed = (name: string | undefined) => {
    if (!name) return "";
    const fonts = child(all(theme, "fontScheme")[0], /^major/.test(name) ? "majorFont" : "minorFont");
    if (/EastAsia$/.test(name)) return child(fonts, "ea")?.attrs.typeface || elements(fonts).find(({ attrs }) => attrs.script === "Hang")?.attrs.typeface || "";
    return child(fonts, "latin")?.attrs.typeface ?? "";
  };

  function charLook(node: Node | undefined): Partial<Char> {
    const look: Partial<Char> = {};
    for (const one of elements(node)) {
      const { val: value } = one.attrs;
      switch (one.tag) {
        case "rFonts": {
          const font = themed(one.attrs.eastAsiaTheme) || one.attrs.eastAsia, latin = themed(one.attrs.asciiTheme) || one.attrs.ascii;
          if (font) look.font = font;
          if (latin) look.latin = latin;
          break;
        }
        case "b": look.bold = isOn(one); break;
        case "i": look.italic = isOn(one); break;
        case "strike": case "dstrike": look.strike = isOn(one); break;
        case "u": look.underline = isOn(one); break;
        case "sz": look.size = Number(value) / 2 || 10; break;
        case "color": look.color = hex(value) || "#000000"; break;
        case "highlight": look.shade = HIGHLIGHTS[value] ?? ""; break;
        case "shd": look.shade = hex(one.attrs.fill) === "#ffffff" ? "" : hex(one.attrs.fill); break;
        case "vertAlign": look.sup = value === "superscript"; look.sub = value === "subscript"; break;
        case "spacing": look.spacing = twips(value); break;
        case "w": look.ratio = Number(value) || 100; break;
        case "em": look.dot = isOn(one); break;
      }
    }
    return look;
  }
  const edge = (node: Node | undefined): Edge | null => (!node || ["nil", "none"].includes(node.attrs.val) ? null : { width: Math.max(0.25, Number(node.attrs.sz ?? 4) / 8), color: hex(node.attrs.color) || "#000000", style: EDGES[node.attrs.val] ?? "SOLID" });
  const boxOf = (borders: Node | undefined, fill: string): Box => ({ left: edge(child(borders, "left") ?? child(borders, "start")), right: edge(child(borders, "right") ?? child(borders, "end")), top: edge(child(borders, "top")), bottom: edge(child(borders, "bottom")), fill });
  function paraLook(node: Node | undefined): ParaLook {
    const look: ParaLook = {};
    for (const one of elements(node)) {
      const { attrs } = one;
      switch (one.tag) {
        case "jc": look.align = ({ center: "CENTER", right: "RIGHT", end: "RIGHT", left: "LEFT", start: "LEFT", distribute: "DISTRIBUTE" } as Record<string, string>)[attrs.val] ?? "JUSTIFY"; break;
        case "ind":
          if (attrs.left ?? attrs.start) look.left = twips(attrs.left ?? attrs.start);
          if (attrs.right ?? attrs.end) look.right = twips(attrs.right ?? attrs.end);
          if (attrs.hanging) look.first = -twips(attrs.hanging); else if (attrs.firstLine) look.first = twips(attrs.firstLine);
          break;
        case "spacing":
          if (attrs.before) look.before = twips(attrs.before);
          if (attrs.after) look.after = twips(attrs.after);
          // The counterpart of what the export does: a line of Word is higher than its letters.
          if (attrs.line) look.line = attrs.lineRule === "exact" || attrs.lineRule === "atLeast" ? { exact: attrs.lineRule === "exact", value: attrs.lineRule === "exact" ? twips(attrs.line) : 160 } : { exact: false, value: Math.round(Number(attrs.line) / 1.9) };
          break;
        case "outlineLvl": look.outline = Number(attrs.val) < 9 ? Number(attrs.val) + 1 : 0; break;
        case "numPr": { const id = val(one, "numId"), level = val(one, "ilvl"); if (id !== undefined) look.list = id === "0" ? "" : id; if (level !== undefined) look.level = Number(level); break; }
        case "wordWrap": look.wrap = isOn(one) ? "word" : "char"; break;
        case "keepNext": look.keepNext = isOn(one); break;
        case "pageBreakBefore": look.breakBefore = isOn(one); break;
        case "pBdr": look.box = { ...boxOf(one, look.box?.fill ?? "") }; break;
        case "shd": { const fill = hex(attrs.fill); if (fill && fill !== "#ffffff") look.box = { ...(look.box ?? NO_BOX), fill }; break; }
      }
    }
    return look;
  }

  // Styles build on each other.
  const styleRoot = child(open("word/styles.xml"), "styles");
  const defaults = child(styleRoot, "docDefaults");
  const base: Look = {
    char: { ...plainChar, size: 10, color: "#000000", ...charLook(child(child(defaults, "rPrDefault"), "rPr")) }, para: paraLook(child(child(defaults, "pPrDefault"), "pPr")),
  };
  const styleNodes = new Map(elements(styleRoot).filter(({ tag }) => tag === "style").map((node) => [node.attrs.styleId, node]));
  /** `parts` are the looks of the first row, every other row and so on in tables. */
  type StyleLook = Look & { borders?: Node; heading: number; parts?: Map<string, Node> };
  const styles = new Map<string, StyleLook>();
  const styleOf = (id: string | undefined, depth = 0): StyleLook => {
    const node = id === undefined ? undefined : styleNodes.get(id);
    if (!node || depth > 20) return { char: {}, para: {}, heading: 0 };
    const known = styles.get(id!);
    if (known) return known;
    const parent = styleOf(val(node, "basedOn"), depth + 1);
    const heading = Number(/^heading (\d)$/i.exec(val(node, "name") ?? "")?.[1] ?? parent.heading);
    const look = { char: { ...parent.char, ...charLook(child(node, "rPr")) }, para: { ...parent.para, ...paraLook(child(node, "pPr")) }, borders: child(child(node, "tblPr"), "tblBorders") ?? parent.borders, heading, parts: new Map([...(parent.parts ?? []), ...elements(node).filter(({ tag }) => tag === "tblStylePr").map((part) => [part.attrs.type, part] as const)]) };
    styles.set(id!, look);
    return look;
  };
  const normal = [...styleNodes.values()].find(({ attrs }) => attrs.type === "paragraph" && ["1", "true"].includes(attrs.default))?.attrs.styleId;

  // Lists
  const numbering = child(open("word/numbering.xml"), "numbering");
  const abstracts = new Map(elements(numbering).filter(({ tag }) => tag === "abstractNum").map((node) => [node.attrs.abstractNumId, node]));
  interface WordLevel { level: Level; bullet: string | null; para: ParaLook }
  const nums = new Map<string, WordLevel[]>();
  const lists: Model["lists"] = new Map();
  for (const num of elements(numbering).filter(({ tag }) => tag === "num")) {
    const abstract = abstracts.get(val(num, "abstractNumId") ?? "");
    const levels: WordLevel[] = [];
    const read = (node: Node, start?: string) => {
      const index = Number(node.attrs.ilvl), format = val(node, "numFmt") ?? "decimal", text = val(node, "lvlText") ?? "";
      // Symbol fonts keep their bullets in places without a meaning of their own.
      const bullet = format !== "bullet" ? null : /[\uf000-\uf8ff]/.test(text) || !text.trim() ? ["●", "○", "■"][index % 3] : text === "o" ? "○" : text === "•" ? "●" : [...text][0];
      levels[index] = { bullet, para: paraLook(child(node, "pPr")), level: { format: FORMATS[format] ?? "DIGIT", text: format === "none" ? "" : text.replace(/%(\d)/g, "^$1"), start: Number(start ?? val(node, "start") ?? 1) } };
    };
    elements(abstract).filter(({ tag }) => tag === "lvl").forEach((node) => read(node));
    for (const change of elements(num).filter(({ tag }) => tag === "lvlOverride")) {
      const index = Number(change.attrs.ilvl), own = child(change, "lvl"), start = val(change, "startOverride");
      if (own) read(own, start); else if (start && levels[index]) levels[index] = { ...levels[index], level: { ...levels[index].level, start: Number(start) } };
    }
    nums.set(num.attrs.numId, levels);
  }
  const listOf = (num: string, level: number): string | null => {
    const found = nums.get(num)?.[level];
    if (!found) return null;
    const id = found.bullet ? `b${found.bullet}` : `n${num}`;
    if (!lists.has(id)) lists.set(id, found.bullet ? { bullet: found.bullet, levels: [] } : { bullet: null, levels: Array.from({ length: 7 }, (_, index) => nums.get(num)![index]?.level ?? { format: "DIGIT", text: `^${index + 1}.`, start: 1 }) });
    return id;
  };
  const counters = new Map<string, number[]>();
  /** The number of a heading, which becomes a part of its text. */
  const labelOf = (num: string, level: number): string => {
    const levels = nums.get(num);
    if (!levels?.[level] || levels[level].bullet) return "";
    const counts = counters.get(num) ?? [];
    counters.set(num, counts);
    counts.length = Math.min(counts.length, level + 1);
    for (let index = 0; index <= level; index++) counts[index] ??= (levels[index]?.level.start ?? 1) - (index === level ? 1 : 0);
    counts[level]++;
    return levels[level].level.text.replace(/\^(\d)/g, (_, one) => numeral(levels[one - 1]?.level.format ?? "DIGIT", counts[one - 1] ?? 1));
  };

  const memos: Memo[] = all(open("word/comments.xml"), "comment").map((node) => ({ id: Number(node.attrs.id), author: node.attrs.author ?? "", date: node.attrs.date ?? "", text: elements(node).filter(({ tag }) => tag === "p").map((p) => all(p, "t").map(textOf).join("")).join("\n") }));
  const memoOpen = new Set<number>();
  const noteNodes = { foot: new Map(all(open("word/footnotes.xml"), "footnote").map((node) => [node.attrs.id, node])), end: new Map(all(open("word/endnotes.xml"), "endnote").map((node) => [node.attrs.id, node])) };
  const noteParts = { foot: relsOf("footnotes.xml"), end: relsOf("endnotes.xml") };
  let lost = 0, noteIds = 0, breakNext = false;

  // Fields span runs and even paragraphs.
  let fields: { code: string; shown: boolean }[] = [];
  const linkOf = (code: string) => safeLink(/^\s*HYPERLINK\s+(?:\\\w\s+)*"([^"]+)"/i.exec(code)?.[1] ?? "");

  function readPara(p: Node, part: Part, around?: Look): Block[] {
    const pPr = child(p, "pPr");
    const style = styleOf(val(pPr, "pStyle") ?? normal);
    const own = paraLook(pPr);
    const direct = { ...base.para, ...around?.para, ...style.para, ...own };
    const num = direct.list || "", level = direct.level ?? 0;
    const fromList = num ? nums.get(num)?.[level]?.para ?? {} : {};
    const look: ParaLook = { ...base.para, ...around?.para, ...style.para, ...fromList, ...(own.left !== undefined || own.first !== undefined ? { left: own.left ?? fromList.left, first: own.first ?? fromList.first } : {}) };
    for (const key of ["align", "right", "before", "after", "line", "box", "keepNext", "breakBefore", "outline", "wrap"] as const) if (own[key] !== undefined) (look as Record<string, unknown>)[key] = own[key];
    const outline = Math.min(10, look.outline ?? style.heading);
    const baseChar = { ...base.char, ...around?.char, ...style.char } as Char;
    const listId = num && !outline ? listOf(num, level) : null;
    const { left = 0, first = 0 } = look;
    const make = (): Para => makePara([], {
      char: { ...baseChar, ...charLook(child(pPr, "rPr")) }, align: look.align ?? "LEFT", left: listId ? Math.max(0, left + Math.min(0, first)) : left, right: look.right ?? 0, first: listId ? 0 : first, before: look.before ?? 0, after: look.after ?? 0,
      line: look.line ?? { exact: false, value: 126 }, outline, breakBefore: !!look.breakBefore, keepNext: !!look.keepNext, wrap: look.wrap ?? "word", box: look.box && (look.box.left || look.box.right || look.box.top || look.box.bottom || look.box.fill) ? look.box : null,
    });
    const out: Block[] = [];
    let para = make();
    if (breakNext) { para.breakBefore = true; breakNext = false; }
    const add = (one: Inline) => para.inlines.push(one);
    const say = (text: string, char: Char, link?: string) => {
      if (!text) return;
      const field = fields.findLast(({ code }) => linkOf(code));
      add({ kind: "text", text, char, link: link || (field && linkOf(field.code)) || undefined, memos: memoOpen.size ? [...memoOpen] : undefined });
    };
    const between = (blocks: Block[]) => {
      if (para.inlines.length) out.push(para);
      out.push(...blocks);
      para = make();
      para.breakBefore = false;
    };
    const inside = (content: Node) => {
      // What stands in a box is read by itself, with fields of its own.
      const kept = fields;
      fields = [];
      const blocks = readBlocks(content, part);
      fields = kept;
      return blocks;
    };
    const drawing = (node: Node) => {
      if (all(node, "rect").some(({ attrs }) => attrs.hr === "t")) { para.box = { ...(para.box ?? NO_BOX), top: { width: 0.5, color: "#a0a0a0", style: "SOLID" } }; return; }
      const boxes = all(node, "txbxContent");
      const extent = all(node, "extent")[0]?.attrs;
      const css = (name: string) => { const found = new RegExp(`(?:^|;)\\s*${name}:\\s*([\\d.]+)(pt|in|px)?`).exec(all(node, "shape")[0]?.attrs.style ?? all(node, "rect")[0]?.attrs.style ?? ""); return found ? Number(found[1]) * (found[2] === "in" ? 72 : found[2] === "px" ? 0.75 : 1) : 0; };
      const width = extent ? Number(extent.cx) / 12700 : css("width"), height = extent ? Number(extent.cy) / 12700 : css("height");
      if (boxes.length) {
        const line = all(node, "ln")[0];
        const stroke: Edge | null = line && !child(line, "noFill") ? { width: Number(line.attrs.w ?? 9525) / 12700, color: hex(all(line, "srgbClr")[0]?.attrs.val) || "#000000", style: "SOLID" } : null;
        const fill = hex(child(child(all(node, "spPr")[0], "solidFill"), "srgbClr")?.attrs.val);
        for (const box of boxes) between([{ kind: "table", rows: 1, cols: 1, align: "LEFT", framed: true, cells: [{ row: 0, col: 0, rows: 1, cols: 1, width, height: 0, valign: "TOP", header: false, box: { left: stroke, right: stroke, top: stroke, bottom: stroke, fill }, blocks: inside(box) }] }]);
        return;
      }
      const ids = [...all(node, "blip").map(({ attrs }) => attrs.embed), ...all(node, "imagedata").map(({ attrs }) => attrs.id)].filter(Boolean);
      const alt = all(node, "docPr")[0]?.attrs.descr ?? "";
      let found = false;
      for (const id of ids) {
        const relation = part.rels.get(id), data = relation && !relation.outside ? files[pathOf(relation.target)] : undefined;
        if (!data) continue;
        add({ kind: "image", name: relation!.target.replace(/^.*\//, ""), bytes: data, width: ids.length > 1 ? 0 : width, height: ids.length > 1 ? 0 : height, alt });
        found = true;
      }
      if (!found) lost++;
    };
    const run = (node: Node, link?: string) => {
      const rPr = child(node, "rPr");
      if (isOn(child(rPr, "vanish"))) return;
      const char = { ...baseChar, ...styleOf(val(rPr, "rStyle")).char, ...charLook(rPr) } as Char;
      for (const one of elements(node)) {
        if (one.tag === "fldChar") {
          if (one.attrs.fldCharType === "begin") fields.push({ code: "", shown: false });
          else if (one.attrs.fldCharType === "separate") { const field = fields[fields.length - 1]; if (field) { field.shown = true; if (/^\s*PAGE\b/i.test(field.code)) add({ kind: "page" }); } }
          else { const field = fields.pop(); if (field && !field.shown && /^\s*PAGE\b/i.test(field.code)) add({ kind: "page" }); }
          continue;
        }
        const field = fields[fields.length - 1];
        if (one.tag === "instrText") { if (field) field.code += textOf(one); continue; }
        // The number of the page is not text.
        if (fields.some(({ code, shown }) => !shown || /^\s*PAGE\b/i.test(code))) continue;
        switch (one.tag) {
          case "t": say(textOf(one), char, link); break;
          case "tab": case "ptab": say("\t", char, link); break;
          case "cr": say("\n", char, link); break;
          case "br":
            if (one.attrs.type === "page") { if (para.inlines.length || out.length) { between([]); para.breakBefore = true; } else breakNext = true; }
            else if (one.attrs.type !== "column") say("\n", char, link);
            break;
          case "noBreakHyphen": say("-", char, link); break;
          case "sym": { const code = parseInt(one.attrs.char ?? "", 16); say(code >= 0xf000 && code <= 0xf0ff ? "●" : code ? String.fromCodePoint(code) : "", char, link); break; }
          case "drawing": case "pict": case "object": drawing(one); break;
          case "footnoteReference": case "endnoteReference": {
            const kind = one.tag === "footnoteReference" ? "foot" : "end", note = noteNodes[kind].get(one.attrs.id);
            if (note) add({ kind: "note", end: kind === "end", id: ++noteIds, blocks: trimNote(readBlocks(note, noteParts[kind])) });
            break;
          }
          case "AlternateContent": alternate(one, (inner) => { if (["drawing", "pict", "object"].includes(inner.tag)) drawing(inner); }); break;
          case "ruby": say(`${all(child(one, "rubyBase"), "t").map(textOf).join("")}(${all(child(one, "rt"), "t").map(textOf).join("")})`, char, link); break;
        }
      }
    };
    const walk = (node: Node, link?: string) => {
      for (const one of elements(node)) {
        switch (one.tag) {
          case "r": run(one, link); break;
          case "hyperlink": { const relation = part.rels.get(one.attrs.id ?? ""); walk(one, relation?.outside ? safeLink(relation.target) : link); break; }
          case "fldSimple": if (/^\s*PAGE\b/i.test(one.attrs.instr ?? "")) add({ kind: "page" }); else walk(one, linkOf(one.attrs.instr ?? "") || link); break;
          case "ins": case "moveTo": case "smartTag": case "customXml": case "sdt": case "sdtContent": case "dir": case "bdo": walk(one, link); break;
          case "commentRangeStart": memoOpen.add(Number(one.attrs.id)); break;
          case "commentRangeEnd": memoOpen.delete(Number(one.attrs.id)); break;
          case "oMath": add({ kind: "equation", script: fromOmml(one), size: baseChar.size || 10, color: "#000000", width: 0, height: 0 }); break;
          case "oMathPara": walk(one, link); break;
          case "AlternateContent": alternate(one, (inner) => { if (inner.tag === "r") run(inner, link); }); break;
        }
      }
    };
    if (outline && num) {
      const label = labelOf(num, level);
      if (label) say(`${label} `, make().char);
    }
    walk(p);
    if (para.inlines.length || !out.length) out.push(para);
    const head = out.find((block): block is Para => block.kind === "para");
    if (listId && head) head.head = { kind: listId[0] === "b" ? "bullet" : "number", list: listId, level: Math.min(6, level), label: "" };
    return out;
  }
  const alternate = (node: Node, use: (inner: Node) => void) => elements(child(node, "Choice") ?? child(node, "Fallback")).forEach(use);
  /** The space behind the number of a note is made anew. */
  const trimNote = (blocks: Block[]) => {
    const first = blocks[0]?.kind === "para" ? blocks[0].inlines[0] : undefined;
    if (first?.kind === "text") first.text = first.text.replace(/^\s+/, "");
    return blocks;
  };

  function readTable(node: Node, part: Part): Table {
    const tblPr = child(node, "tblPr");
    const style = styleOf(val(tblPr, "tblStyle"));
    const borders = child(tblPr, "tblBorders") ?? style.borders;
    const grid = elements(child(node, "tblGrid")).map(({ attrs }) => twips(attrs.w));
    const cells: TableCell[] = [];
    const lookNode = child(tblPr, "tblLook")?.attrs ?? {}, bits = parseInt(lookNode.val ?? "04A0", 16);
    const uses = (name: string, bit: number) => (lookNode[name] === undefined ? (bits & bit) !== 0 : isOn({ tag: "", attrs: { val: lookNode[name] }, children: [] }));
    const [firstRow, lastRow, firstCol, lastCol, noRows] = [uses("firstRow", 0x20), uses("lastRow", 0x40), uses("firstColumn", 0x80), uses("lastColumn", 0x100), uses("noHBand", 0x200)];
    const open = new Map<number, TableCell>();
    const under = (parent: Node, tag: string): Node[] => elements(parent).flatMap((one) => (one.tag === tag ? [one] : ["sdt", "sdtContent", "ins", "customXml"].includes(one.tag) ? under(one, tag) : []));
    const rows = under(node, "tr").filter((tr) => !child(child(tr, "trPr"), "del"));
    rows.forEach((tr, row) => {
      const trPr = child(tr, "trPr");
      let col = Number(val(trPr, "gridBefore") ?? 0);
      for (const tc of under(tr, "tc")) {
        const tcPr = child(tc, "tcPr");
        const cols = Math.max(1, Number(val(tcPr, "gridSpan") ?? 1)), merge = child(tcPr, "vMerge");
        const above = open.get(col);
        if (merge && merge.attrs.val !== "restart" && above && above.cols === cols) { above.rows++; col += cols; continue; }
        const own = child(tcPr, "tcBorders");
        const top = firstRow && row === 0;
        // From the weakest to the strongest.
        const parts = [!noRows && !top && ((row - (firstRow ? 1 : 0)) % 2 ? "band2Horz" : "band1Horz"), lastCol && col + cols >= grid.length && "lastCol", firstCol && col === 0 && "firstCol", lastRow && row === rows.length - 1 && "lastRow", top && "firstRow"].flatMap((name) => (name && style.parts?.get(name)) || []);
        const partCells = parts.map((part) => child(part, "tcPr")).reverse(), partBorders = partCells.map((one) => child(one, "tcBorders"));
        const around: Look = { char: Object.assign({}, style.char, ...parts.map((part) => charLook(child(part, "rPr")))), para: Object.assign({}, style.para, ...parts.map((part) => paraLook(child(part, "pPr")))) };
        const pick = (side: string, other: string, inner: string, atEdge: boolean) => edge(child(own, side) ?? child(own, other) ?? partBorders.map((one) => child(one, side) ?? child(one, other)).find(Boolean) ?? child(borders, atEdge ? side : inner) ?? (atEdge ? child(borders, other) : undefined));
        const shade = child(tcPr, "shd") ?? partCells.map((one) => child(one, "shd")).find(Boolean), fill = hex(shade?.attrs.fill);
        const cell: TableCell = {
          row, col, rows: 1, cols, width: grid.length ? grid.slice(col, col + cols).reduce((sum, one) => sum + one, 0) : twips(child(tcPr, "tcW")?.attrs.w), height: twips(val(trPr, "trHeight")), valign: ({ center: "CENTER", bottom: "BOTTOM" } as Record<string, string>)[val(tcPr, "vAlign") ?? ""] ?? "TOP", header: isOn(child(trPr, "tblHeader")),
          box: { left: pick("left", "start", "insideV", col === 0), right: pick("right", "end", "insideV", col + cols >= grid.length), top: pick("top", "top", "insideH", row === 0), bottom: pick("bottom", "bottom", "insideH", row === rows.length - 1), fill: fill === "#ffffff" ? "" : fill },
          blocks: readBlocks(tc, part, around),
        };
        cells.push(cell);
        for (let at = col; at < col + cols; at++) open.delete(at);
        if (merge) open.set(col, cell);
        col += cols;
      }
    });
    return { kind: "table", rows: rows.length, cols: Math.max(grid.length, ...cells.map(({ col, cols }) => col + cols)), cells, align: ({ center: "CENTER", right: "RIGHT", end: "RIGHT" } as Record<string, string>)[val(tblPr, "jc") ?? ""] ?? "LEFT", framed: false };
  }
  function readBlocks(node: Node, part: Part, around?: Look): Block[] {
    return elements(node).flatMap((one): Block[] => {
      switch (one.tag) {
        case "p": return readPara(one, part, around);
        case "tbl": { const table = readTable(one, part); return table.cells.length ? [table] : []; }
        case "sdt": case "sdtContent": case "customXml": case "ins": case "moveTo": return readBlocks(one, part, around);
        case "AlternateContent": return readBlocks(child(one, "Choice") ?? child(one, "Fallback") ?? one, part, around);
        case "altChunk": lost++; return [];
        default: return [];
      }
    });
  }

  function sectionOf(node: Node | undefined, blocks: Block[]): Section {
    const section = makeSection(blocks);
    const page = child(node, "pgSz")?.attrs, edges = child(node, "pgMar")?.attrs, columns = child(node, "cols")?.attrs;
    if (page) [section.width, section.height] = [twips(page.w) || 595, twips(page.h) || 842];
    if (edges) {
      // In Hangul the header stands above the text instead of in its margin.
      const [top, bottom, header, footer] = [Math.abs(twips(edges.top)), Math.abs(twips(edges.bottom)), twips(edges.header), twips(edges.footer)];
      section.margin = { left: twips(edges.left) + twips(edges.gutter), right: twips(edges.right), top: Math.min(header, top), header: Math.max(0, top - header), bottom: Math.min(footer, bottom), footer: Math.max(0, bottom - footer) };
    }
    if (columns?.num) { section.columns = Number(columns.num) || 1; section.gap = twips(columns.space ?? "720"); }
    for (const [tag, bands] of [["headerReference", section.headers], ["footerReference", section.footers]] as [string, Band[]][]) {
      for (const { attrs } of elements(node).filter((one) => one.tag === tag && one.attrs.type !== "first")) {
        const target = main.rels.get(attrs.id)?.target;
        if (!target) continue;
        const even = attrs.type === "even";
        if (even && !twoSided) continue;
        const root = elements(open(pathOf(target)))[0];
        if (root) bands.push({ apply: even ? "EVEN" : twoSided ? "ODD" : "BOTH", blocks: readBlocks(root, relsOf(target.replace(/^.*\//, ""))) });
      }
    }
    return section;
  }
  const twoSided = isOn(child(child(open("word/settings.xml"), "settings"), "evenAndOddHeaders"));
  const body = child(child(open("word/document.xml"), "document"), "body");
  if (!body) throw new Error("word/document.xml");
  const sections: Section[] = [];
  let blocks: Block[] = [];
  for (const one of elements(body)) {
    const end = one.tag === "p" ? child(child(one, "pPr"), "sectPr") : undefined;
    if (one.tag !== "sectPr") blocks.push(...readBlocks({ tag: "body", attrs: {}, children: [one] }, main));
    if (end) { sections.push(sectionOf(end, blocks)); blocks = []; }
  }
  const last = child(body, "sectPr");
  // A section that goes on in the same page has no counterpart, so its text joins the one before.
  if (blocks.length || !sections.length) sections.push(sectionOf(last, blocks));
  const starts = [...elements(body).flatMap((one) => (one.tag === "p" ? child(child(one, "pPr"), "sectPr") ?? [] : [])), ...(last ? [last] : [])];
  const joined: Section[] = [];
  sections.forEach((section, index) => {
    if (index && val(starts[index], "type") === "continuous") joined[joined.length - 1].blocks.push(...section.blocks);
    else joined.push(section);
  });
  return { sections: joined, lists, memos, lost };
}

const NARY: Record<string, string> = { "∑": "sum", "∏": "prod", "∫": "int", "∬": "dint", "∭": "tint", "∮": "oint", "⋃": "union", "⋂": "inter" };
const SIGNS: Record<string, string> = { "±": "+-", "∓": "-+", "≤": "<=", "≥": ">=", "≠": "!=", "→": "->", "∞": "inf", "×": "times", "÷": "div", "∂": "partial", "∇": "nabla", "∈": "in", "∉": "notin", "⋅": "cdot", "·": "cdot", "…": "ldots", "⋯": "cdots", "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "epsilon", "θ": "theta", "λ": "lambda", "μ": "mu", "π": "pi", "ρ": "rho", "σ": "sigma", "τ": "tau", "φ": "phi", "χ": "chi", "ψ": "psi", "ω": "omega", "Δ": "DELTA", "Σ": "SIGMA", "Ω": "OMEGA", "Γ": "GAMMA", "Π": "PI", "Φ": "PHI", "Ψ": "PSI", "Θ": "THETA", "Λ": "LAMBDA" };
/** Word's formulas as Hangul's equation script. */
export function fromOmml(node: Node): string {
  const inside = (one: Node | undefined): string => elements(one).map(read).filter(Boolean).join(" ");
  const group = (one: Node | undefined) => `{${inside(one)}}`;
  function read(one: Node): string {
    const properties = child(one, `${one.tag}Pr`);
    const character = (tag: string, usual: string) => child(properties, tag)?.attrs.val ?? usual;
    switch (one.tag) {
      case "r": return elements(one).filter(({ tag }) => tag === "t").map((t) => textOf(t).replace(/[^\x00-\x7f]/g, (char) => (SIGNS[char] ? ` ${SIGNS[char]} ` : char)).replace(/[가-힣]+/g, '"$&"')).join("").trim();
      case "f": return val(properties, "type") === "lin" ? `${group(child(one, "num"))} / ${group(child(one, "den"))}` : `{${group(child(one, "num"))} over ${group(child(one, "den"))}}`;
      case "sSup": return `${group(child(one, "e"))}^${group(child(one, "sup"))}`;
      case "sSub": return `${group(child(one, "e"))}_${group(child(one, "sub"))}`;
      case "sSubSup": return `${group(child(one, "e"))}_${group(child(one, "sub"))}^${group(child(one, "sup"))}`;
      case "rad": { const degree = inside(child(one, "deg")); return degree ? `root {${degree}} of ${group(child(one, "e"))}` : `sqrt ${group(child(one, "e"))}`; }
      case "nary": {
        const sub = inside(child(one, "sub")), sup = inside(child(one, "sup"));
        return `${NARY[character("chr", "∫")] ?? "int"}${sub ? `_{${sub}}` : ""}${sup ? `^{${sup}}` : ""} ${group(child(one, "e"))}`;
      }
      case "d": {
        const parts = elements(one).filter(({ tag }) => tag === "e").map(inside).join(` ${character("sepChr", "|")} `);
        const side = (text: string) => (text === "{" ? "lbrace" : text === "}" ? "rbrace" : text || ".");
        return `left ${side(character("begChr", "("))} ${parts} right ${side(character("endChr", ")"))}`;
      }
      case "m": return `{matrix{${elements(one).filter(({ tag }) => tag === "mr").map((row) => elements(row).filter(({ tag }) => tag === "e").map(inside).join(" & ")).join(" # ")}}}`;
      case "eqArr": return `{eqalign{${elements(one).filter(({ tag }) => tag === "e").map(inside).join(" # ")}}}`;
      case "limLow": return `${inside(child(one, "e"))} _${group(child(one, "lim"))}`;
      case "limUpp": return `${inside(child(one, "e"))} ^${group(child(one, "lim"))}`;
      case "func": return `${inside(child(one, "fName"))} ${group(child(one, "e"))}`;
      case "acc": return `${({ "̂": "hat", "̃": "tilde", "⃗": "vec", "̇": "dot", "̈": "ddot", "̅": "bar" } as Record<string, string>)[character("chr", "̂")] ?? "hat"} ${group(child(one, "e"))}`;
      case "bar": return `${character("pos", "bot") === "top" ? "bar" : "under"} ${group(child(one, "e"))}`;
      default: return /Pr$/.test(one.tag) ? "" : inside(one);
    }
  }
  return inside(node);
}
