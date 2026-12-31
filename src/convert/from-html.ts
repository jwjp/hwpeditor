import { edgeOf, GRID, HEADINGS, makePara, makeSection, makeRule, makeText, NO_BOX, plainChar, safeLink, spaceTables, type Block, type Char, type Head, type Inline, type Model, type Para, type Table, type TableCell } from "./model.ts";

// Reads HTML from the clipboard: pages and the answers of assistants, whose headings and lists the engine turns into plain lines.

const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "HEAD", "TITLE", "META", "LINK", "NOSCRIPT", "BUTTON", "SELECT", "INPUT", "TEXTAREA", "SVG", "IFRAME", "OBJECT", "VIDEO", "AUDIO", "CANVAS"]);
const BLOCKS = new Set(["P", "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "ASIDE", "NAV", "FIGURE", "FIGCAPTION", "ADDRESS", "DL", "DT", "DD", "FORM", "FIELDSET", "DETAILS", "SUMMARY", "CENTER", "BODY", "HTML"]);
const PALE = edgeOf("#c9ced6");
interface State { char: Char; link?: string; left: number; align: string; pre: boolean }

/** Whether the engine would lose what gives this text its form. Office programs write HTML of their own, which it knows better. */
export const needsReader = (html: string) => /<(h[1-6]|ul|ol|pre|blockquote)\b|<a\b[^>]*\bhref=["']?https?:/i.test(html) && !/urn:schemas-microsoft-com|class=["']?Mso|<meta[^>]+(?:Hancom|HWP|Excel|Word)|xmlns:hp=/i.test(html);

function colorOf(value: string): string {
  const parts = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,/\s]+([\d.]+%?))?\)$/.exec(value);
  if (parts) return parts[4] !== undefined && parseFloat(parts[4]) < 0.05 ? "" : `#${parts.slice(1, 4).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`;
  return /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : "";
}

export function fromHtml(html: string): Model {
  const page = new DOMParser().parseFromString(html, "text/html");
  const lists: Model["lists"] = new Map();
  let lost = 0;

  function lookOf(element: HTMLElement, state: State): State {
    const { style, tagName: tag } = element;
    const char = { ...state.char };
    if (["B", "STRONG", "TH"].includes(tag)) char.bold = true;
    if (["I", "EM", "CITE", "VAR"].includes(tag)) char.italic = true;
    if (["U", "INS"].includes(tag)) char.underline = true;
    if (["S", "DEL", "STRIKE"].includes(tag)) char.strike = true;
    if (tag === "SUP") char.sup = true;
    if (tag === "SUB") char.sub = true;
    if (tag === "MARK") char.shade = "#fdf0b3";
    if (["CODE", "KBD", "SAMP"].includes(tag) && !state.pre) char.shade = "#eceff3";
    if (style.fontWeight) char.bold = style.fontWeight === "bold" || Number(style.fontWeight) >= 600;
    if (style.fontStyle) char.italic = style.fontStyle === "italic";
    if (/underline/.test(style.textDecorationLine || style.textDecoration)) char.underline = true;
    if (/line-through/.test(style.textDecorationLine || style.textDecoration)) char.strike = true;
    let { link, align, pre } = state;
    if (tag === "A") { link = safeLink(element.getAttribute("href") ?? "") || link; if (link) Object.assign(char, { color: "#2443a8", underline: true }); }
    const to = style.textAlign || element.getAttribute("align") || "";
    if (/^(left|center|right)$/.test(to)) align = to.toUpperCase();
    if (tag === "PRE" || /^pre/.test(style.whiteSpace)) pre = true;
    return { ...state, char, link, align, pre };
  }

  function read(parent: Node, start: State): Block[] {
    const out: Block[] = [];
    let line: Inline[] = [];
    let space = true;
    let like: Partial<Para> = {};
    const flush = () => {
      const last = line[line.length - 1];
      if (last?.kind === "text" && !start.pre) last.text = last.text.replace(/[ \n]+$/, "");
      if (line.some((one) => one.kind !== "text" || one.text.trim())) out.push(makePara(line, { left: start.left, align: start.align || "JUSTIFY", after: 4, ...like }));
      line = [];
      space = true;
    };
    const walk = (node: Node, state: State) => {
      if (node.nodeType === 3) {
        let text = node.nodeValue ?? "";
        if (!state.pre) { text = text.replace(/[ \t\r\n]+/g, " "); if (space) text = text.replace(/^ /, ""); if (text) space = text.endsWith(" "); }
        if (text) line.push(makeText(text, state.char, state.link));
        return;
      }
      if (node.nodeType !== 1) return;
      const element = node as HTMLElement, tag = element.tagName.toUpperCase();
      if (SKIP.has(tag) || element.hidden || element.getAttribute("aria-hidden") === "true" || element.style?.display === "none") return;
      if (tag === "BR") { line.push(makeText("\n", state.char)); space = true; return; }
      if (tag === "IMG") {
        const data = /^data:image\/(?:png|jpeg|gif|bmp);base64,([\w+/=\s]+)$/.exec(element.getAttribute("src") ?? "");
        if (data) line.push({ kind: "image", name: "image", bytes: Uint8Array.from(atob(data[1].replace(/\s/g, "")), (one) => one.charCodeAt(0)), width: (Number(element.getAttribute("width")) || 0) * 0.75, height: (Number(element.getAttribute("height")) || 0) * 0.75, alt: element.getAttribute("alt") ?? "" });
        else lost++;
        return;
      }
      const inner = lookOf(element, state);
      const heading = /^H([1-6])$/.exec(tag);
      if (heading) {
        flush();
        const level = Number(heading[1]);
        const char: Char = { ...inner.char, bold: true, size: HEADINGS[level - 1] };
        like = { char, outline: level, before: level < 3 ? 12 : 9, keepNext: true, align: inner.align || "LEFT" };
        element.childNodes.forEach((one) => walk(one, { ...inner, char }));
        flush();
        like = {};
      } else if (tag === "UL" || tag === "OL") { flush(); out.push(...list(element, inner, 0)); }
      else if (tag === "TABLE") { flush(); const one = table(element as HTMLTableElement, inner); if (one) out.push(one); }
      else if (tag === "HR") { flush(); out.push(makeRule()); }
      else if (tag === "PRE") {
        flush();
        const lines = (element.textContent ?? "").replace(/\n$/, "").split("\n");
        out.push({ kind: "table", rows: 1, cols: 1, align: "LEFT", framed: true, gap: 6, cells: [{ row: 0, col: 0, rows: 1, cols: 1, width: 0, height: 0, valign: "CENTER", header: false, box: { left: PALE, right: PALE, top: PALE, bottom: PALE, fill: "#f4f5f7" }, blocks: lines.map((text) => makePara(text ? [makeText(text, { ...plainChar, size: 9 })] : [], { align: "LEFT", line: { exact: false, value: 140 } })) }] });
      } else if (tag === "BLOCKQUOTE") {
        flush();
        out.push(...read(element, { ...inner, left: start.left + 12 }).map((block): Block => (block.kind === "para" && !block.head && !block.outline ? { ...block, box: { ...NO_BOX, left: edgeOf("#a9b2bf", 1.5) } } : block)));
      } else if (BLOCKS.has(tag)) {
        flush();
        like = { align: inner.align || "JUSTIFY" };
        element.childNodes.forEach((one) => walk(one, inner));
        flush();
        like = {};
      } else element.childNodes.forEach((one) => walk(one, inner));
    };
    parent.childNodes.forEach((node) => walk(node, start));
    flush();
    return spaceTables(out);
  }

  function list(element: HTMLElement, state: State, level: number): Block[] {
    const ordered = element.tagName === "OL", id = `h${lists.size}`;
    lists.set(id, ordered ? { bullet: null, levels: Array.from({ length: 7 }, (_, index) => ({ format: "DIGIT", text: `^${index + 1}.`, start: index ? 1 : Number(element.getAttribute("start")) || 1 })) } : { bullet: ["●", "○", "■"][level % 3], levels: [] });
    const left = state.left + level * 12;
    return [...element.children].flatMap((item): Block[] => {
      if (item.tagName === "UL" || item.tagName === "OL") return list(item as HTMLElement, state, level + 1);
      const own: Block[] = [];
      let piece = page.createElement("div");
      const inner = lookOf(item as HTMLElement, state);
      const end = () => { if (piece.childNodes.length) own.push(...read(piece, { ...inner, left })); piece = page.createElement("div"); };
      for (const node of [...item.childNodes]) {
        const nested = node.nodeType === 1 && /^[UO]L$/.test((node as HTMLElement).tagName);
        if (nested) { end(); own.push(...list(node as HTMLElement, state, level + 1)); } else piece.append(node);
      }
      end();
      const head: Head = { kind: ordered ? "number" : "bullet", list: id, level: Math.min(6, level), label: "" };
      const first = own[0];
      if (first?.kind === "para" && !first.head) own[0] = { ...first, head, after: 1 };
      return own;
    });
  }

  function table(element: HTMLTableElement, state: State): Table | null {
    const cells: TableCell[] = [];
    const taken = new Set<string>();
    [...element.rows].forEach((tr, row) => {
      let col = 0;
      for (const td of tr.cells) {
        while (taken.has(`${row}:${col}`)) col++;
        const cols = Math.min(200, Math.max(1, td.colSpan)), rows = Math.min(element.rows.length - row, Math.max(1, td.rowSpan || 1));
        for (let r = row; r < row + rows; r++) for (let c = col; c < col + cols; c++) taken.add(`${r}:${c}`);
        const header = td.tagName === "TH", inner = lookOf(td, { ...state, left: 0, align: header ? "CENTER" : "LEFT" });
        cells.push({ row, col, rows, cols, width: 0, height: 0, header: header && !row, valign: "CENTER", box: { ...GRID, fill: colorOf(td.style.backgroundColor) || (header ? "#e9edf8" : "") }, blocks: read(td, inner).map((block) => (block.kind === "para" ? { ...block, after: 0 } : block)) });
        col += cols;
      }
    });
    return cells.length ? { kind: "table", rows: element.rows.length, cols: Math.max(...cells.map(({ col, cols }) => col + cols)), cells, align: "LEFT", framed: false, gap: 6 } : null;
  }

  const blocks = read(page.body, { char: plainChar, left: 0, align: "", pre: false });
  return { sections: [makeSection(blocks)], lists, memos: [], lost };
}
