import { strFromU8, unzipSync } from "fflate";
import SSF from "ssf";
import { all, child, elements, parseXml, textOf, type Node } from "./xml.ts";
import { GRID, makePara, makeText, NO_BOX, plainChar, type Box, type Edge, type Table, type TableCell } from "./model.ts";

// Cells of a workbook as a table. Values are shown with the number formats of the file.

export interface Area { r0: number; c0: number; r1: number; c1: number }
export interface Cell { text: string; number: boolean; style: number; centered?: boolean }
interface Look { bold: boolean; italic: boolean; underline: boolean; strike: boolean; size: number; color: string; box: Box; align: string; valign: string; format: string | number }
export interface Sheet {
  /** Rows that hold something, each with its cells by column. */
  rows: Map<number, Map<number, Cell>>;
  merges: Area[]; widths: (col: number) => number; hiddenRows: Set<number>; hiddenCols: (col: number) => boolean;
  /** Rows after the limit were left out. */
  cut: boolean;
  /** Formulas without a kept result. */
  empty: number;
  look: (style: number) => Look | null;
}
/** `plain` says that the sheets do not tell how their cells look. */
export interface Book { names: string[]; hidden: boolean[]; plain?: boolean; open: (index: number) => Sheet }

export const MAX_ROWS = 20_000;
/** Building a table takes longer with every cell, so there is an end to it. */
export const MAX_CELLS = 5000;
export const MAX_LETTERS = 300_000;
/** Excel itself keeps no more in a cell. */
const MAX_TEXT = 32_767;

export const columnName = (col: number): string => (col >= 26 ? columnName(Math.floor(col / 26) - 1) : "") + String.fromCharCode(65 + (col % 26));
const columnOf = (letters: string) => [...letters.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
export const areaName = ({ r0, c0, r1, c1 }: Area) => `${columnName(c0)}${r0 + 1}:${columnName(c1)}${r1 + 1}`;
export function parseArea(text: string): Area | null {
  const match = /^\s*\$?([A-Z]{1,3})\$?(\d{1,7})\s*(?::\s*\$?([A-Z]{1,3})\$?(\d{1,7}))?\s*$/i.exec(text);
  if (!match) return null;
  const [a, b, c, d] = [Number(match[2]) - 1, columnOf(match[1]), Number(match[4] ?? match[2]) - 1, columnOf(match[3] ?? match[1])];
  const area = { r0: Math.min(a, c), c0: Math.min(b, d), r1: Math.max(a, c), c1: Math.max(b, d) };
  return area.r0 < 0 || area.r1 >= 1_048_576 || area.c1 >= 16_384 ? null : area;
}

// Numbers and dates

/** Formats that a Korean Excel names only by number. */
const KOREAN: Record<number, string> = {
  14: "yyyy-mm-dd", 22: "yyyy-mm-dd h:mm", 27: 'yyyy"年" mm"月" dd"日"', 28: "mm-dd", 29: "mm-dd", 30: "mm-dd-yy", 31: 'yyyy"년" mm"월" dd"일"', 32: 'h"시" mm"분"', 33: 'h"시" mm"분" ss"초"', 34: "yyyy-mm-dd", 35: "yyyy-mm-dd", 36: 'yyyy"年" mm"月" dd"日"',
  50: 'yyyy"年" mm"月" dd"日"', 51: "mm-dd", 52: "yyyy-mm-dd", 53: "yyyy-mm-dd", 54: "mm-dd", 55: "yyyy-mm-dd", 56: "yyyy-mm-dd", 57: 'yyyy"年" mm"月" dd"日"', 58: "mm-dd",
};
const DAYS = "일월화수목금토";
export function showNumber(value: number, format: string | number, date1904 = false): string {
  let pattern = typeof format === "number" ? KOREAN[format] ?? format : format;
  if (typeof pattern === "string") {
    const korean = !/\[\$[^\]]*-(?:0{0,5}409|en)/i.test(pattern), day = DAYS[(((Math.floor(value) + (date1904 ? 1462 : 0) - 1) % 7) + 7) % 7];
    // Quoted parts stay as they are.
    pattern = pattern.split(/("[^"]*"|\\.|\[[^\]]*\]|[_*].)/).map((part, index) => (index % 2 ? part
      // Signs such as △ stand for themselves, which the formatter only knows in quotes.
      : part.replace(/[^\x00-\x7f]+/g, '"$&"').replace(/a{3,4}/gi, (sign) => (korean ? `"${day}${sign.length > 3 ? "요일" : ""}"` : sign.length > 3 ? "dddd" : "ddd")))).join("");
    if (korean && /AM\/PM/i.test(pattern)) { const half = (((value % 1) + 1) % 1) + 1e-9 < 0.5 ? "오전" : "오후"; return SSF.format(pattern, value, { date1904 }).replace(/\b[AP]M\b/, half).trim(); }
  }
  try { return SSF.format(pattern, value, { date1904 }).trim(); } catch { return String(value); }
}

// Colours

const BASIC = ["000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF"];
const INDEXED = [...BASIC, ...BASIC, ..."800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333".split(" ")];
/** Makes a colour lighter or darker, as Excel does with those of a theme. */
export function tinted(hex: string, tint: number): string {
  if (!tint) return hex;
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const high = Math.max(r, g, b), low = Math.min(r, g, b), span = high - low;
  const old = (high + low) / 2, light = tint < 0 ? old * (1 + tint) : old + (1 - old) * tint;
  const full = span ? span / (1 - Math.abs(2 * old - 1)) : 0;
  const hue = !span ? 0 : high === r ? ((g - b) / span + 6) % 6 : high === g ? (b - r) / span + 2 : (r - g) / span + 4;
  const chroma = (1 - Math.abs(2 * light - 1)) * full, second = chroma * (1 - Math.abs((hue % 2) - 1)), base = light - chroma / 2;
  const parts = [[chroma, second, 0], [second, chroma, 0], [0, chroma, second], [0, second, chroma], [second, 0, chroma], [chroma, 0, second]][Math.floor(hue) % 6];
  return parts.map((part) => Math.round(Math.min(1, Math.max(0, part + base)) * 255).toString(16).padStart(2, "0")).join("");
}

const BORDERS: Record<string, [number, string]> = { hair: [0.28, "DOT"], thin: [0.34, "SOLID"], medium: [1.1, "SOLID"], thick: [1.7, "SOLID"], double: [1.4, "DOUBLE_SLIM"], dotted: [0.34, "DOT"], dashed: [0.34, "DASH"], dashDot: [0.34, "DASH_DOT"], dashDotDot: [0.34, "DASH_DOT_DOT"], mediumDashed: [1.1, "DASH"], mediumDashDot: [1.1, "DASH_DOT"], mediumDashDotDot: [1.1, "DASH_DOT_DOT"], slantDashDot: [1.1, "DASH_DOT"] };
const on = (node: Node | undefined) => !!node && !["0", "false", "none"].includes(node.attrs.val ?? "1");
const yes = (value: string | undefined) => value === "1" || value === "true";

export function readBook(bytes: Uint8Array): Book {
  const files = unzipSync(bytes, { filter: ({ name }) => /\.(xml|rels)$/i.test(name) && !/[\\/](drawings|charts|pivot\w*|externalLinks)[\\/]/i.test(name) });
  // Some programs write names with a slash in front, or with backslashes.
  const byName = new Map(Object.entries(files).map(([name, data]) => [name.replace(/\\/g, "/").replace(/^\//, "").toLowerCase(), data]));
  const read = (name: string) => { const data = byName.get(name.toLowerCase()); return data && strFromU8(data); };
  const open = (name: string) => parseXml(read(name) ?? "");
  const targets = (name: string, folder: string) => all(open(name), "Relationship").map(({ attrs }) => ({ id: attrs.Id, type: attrs.Type ?? "", path: attrs.Target?.startsWith("/") ? attrs.Target.slice(1) : folder + (attrs.Target ?? "").replace(/^\.\//, "") }));

  const main = targets("_rels/.rels", "").find(({ type }) => type.endsWith("/officeDocument"))?.path ?? "xl/workbook.xml";
  const folder = main.replace(/[^/]*$/, ""), book = open(main);
  const parts = targets(`${folder}_rels/${main.slice(folder.length)}.rels`, folder);
  const partOf = (kind: string, usual: string) => parts.find(({ type }) => type.endsWith(`/${kind}`))?.path ?? folder + usual;
  const sheets = all(book, "sheet").flatMap((node) => {
    const part = parts.find(({ id }) => id === node.attrs.id);
    return part && /\/worksheet$/.test(part.type) ? [{ name: node.attrs.name ?? "", hidden: /hidden/i.test(node.attrs.state ?? ""), path: part.path }] : [];
  });
  if (!sheets.length) throw new Error("The workbook has no sheets");
  const date1904 = yes(all(book, "workbookPr")[0]?.attrs.date1904);

  let strings: string[] | undefined;
  const words = (node: Node): string => elements(node).map((one) => (one.tag === "t" ? textOf(one) : one.tag === "r" ? words(one) : "")).join("").replace(/_x([\da-f]{4})_/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16))).slice(0, MAX_TEXT);
  const shared = (index: number) => {
    strings ??= [...(read(partOf("sharedStrings", "sharedStrings.xml")) ?? "").matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map(([, inner]) => words(parseXml(inner ?? "")));
    return strings[index] ?? "";
  };

  const styles = open(partOf("styles", "styles.xml"));
  const scheme = elements(all(open(partOf("theme", "theme/theme1.xml")), "clrScheme")[0]).map((node) => { const [one] = elements(node); return one?.attrs.lastClr ?? one?.attrs.val ?? "000000"; });
  const custom = all(all(styles, "indexedColors")[0], "rgbColor").map(({ attrs }) => (attrs.rgb ?? "").slice(-6));
  const colorOf = (node: Node | undefined): string => {
    if (!node) return "";
    const { rgb, theme, indexed, tint } = node.attrs;
    // The two darkest and lightest colours of a theme are numbered the other way round.
    const hex = rgb ? rgb.slice(-6) : theme !== undefined ? scheme[[1, 0, 3, 2][Number(theme)] ?? Number(theme)] : indexed !== undefined ? custom[Number(indexed)] ?? INDEXED[Number(indexed)] : "";
    return hex && /^[\da-f]{6}$/i.test(hex) ? `#${tinted(hex, Number(tint ?? 0)).toLowerCase()}` : "";
  };
  const section = (tag: string) => elements(child(child(styles, "styleSheet"), tag));
  const formats = new Map(section("numFmts").map(({ attrs }) => [Number(attrs.numFmtId), attrs.formatCode ?? "General"]));
  const fonts = section("fonts"), fills = section("fills"), borders = section("borders"), xfs = section("cellXfs");
  const looks = new Map<number, Look | null>();
  const look = (style: number): Look | null => {
    const known = looks.get(style);
    if (known !== undefined) return known;
    const xf = xfs[style];
    let made: Look | null = null;
    if (xf) {
      const font = fonts[Number(xf.attrs.fontId ?? 0)], pattern = child(fills[Number(xf.attrs.fillId ?? 0)], "patternFill"), border = borders[Number(xf.attrs.borderId ?? 0)], align = child(xf, "alignment")?.attrs ?? {}, id = Number(xf.attrs.numFmtId ?? 0);
      const edge = (...names: string[]): Edge | null => {
        const side = names.map((name) => child(border, name)).find(Boolean), kind = BORDERS[side?.attrs.style ?? ""];
        return kind ? { width: kind[0], style: kind[1], color: colorOf(child(side, "color")) || "#000000" } : null;
      };
      const fill = pattern?.attrs.patternType === "solid" ? colorOf(child(pattern, "fgColor")) : "", color = colorOf(child(font, "color"));
      made = {
        bold: on(child(font, "b")), italic: on(child(font, "i")), underline: on(child(font, "u")), strike: on(child(font, "strike")), size: Number(child(font, "sz")?.attrs.val ?? 0), color: color === "#000000" ? "" : color,
        box: { left: edge("left", "start"), right: edge("right", "end"), top: edge("top"), bottom: edge("bottom"), fill: fill === "#ffffff" ? "" : fill },
        align: ({ left: "LEFT", center: "CENTER", centerContinuous: "CENTER", right: "RIGHT", justify: "JUSTIFY", distributed: "DISTRIBUTE" } as Record<string, string>)[align.horizontal] ?? "",
        valign: ({ top: "TOP", bottom: "BOTTOM" } as Record<string, string>)[align.vertical] ?? "CENTER", format: formats.get(id) ?? id,
      };
    }
    looks.set(style, made);
    return made;
  };

  const readSheet = (path: string): Sheet => {
    const xml = read(path);
    if (xml === undefined) throw new Error("The sheet is missing in the file");
    const start = xml.search(/<(?:\w+:)?sheetData\b/), head = parseXml(start < 0 ? xml : `${xml.slice(0, start)}</x>`);
    const rows = new Map<number, Map<number, Cell>>(), hiddenRows = new Set<number>();
    let next = 0, cut = false, empty = 0;
    const pattern = /<(?:\w+:)?row\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g;
    pattern.lastIndex = Math.max(0, start);
    for (let match = pattern.exec(xml); match; match = pattern.exec(xml)) {
      const attr = (name: string) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)`).exec(match[1])?.[1];
      const row = attr("r") ? Number(attr("r")) - 1 : next;
      next = row + 1;
      if (rows.size >= MAX_ROWS) { cut = true; break; }
      if (yes(attr("hidden"))) hiddenRows.add(row);
      const cells = new Map<number, Cell>();
      let col = 0;
      for (const node of match[2] ? elements(parseXml(match[2])) : []) {
        if (node.tag !== "c") continue;
        const letters = /^[A-Z]+/i.exec(node.attrs.r ?? "")?.[0];
        if (letters) col = columnOf(letters);
        const at = col++, style = Number(node.attrs.s ?? 0), value = textOf(child(node, "v")), kind = node.attrs.t ?? "n";
        if (child(node, "f") && !child(node, "v")) empty++;
        if (kind === "inlineStr") { const inner = child(node, "is"); cells.set(at, { text: inner ? words(inner) : "", number: false, style }); continue; }
        if (value === "") { cells.set(at, { text: "", number: false, style }); continue; }
        if (kind === "s") cells.set(at, { text: shared(Number(value)), number: false, style });
        else if (kind === "b") cells.set(at, { text: value === "1" ? "TRUE" : "FALSE", number: false, style, centered: true });
        else if (kind === "e") cells.set(at, { text: value, number: false, style, centered: true });
        else if (kind === "str") cells.set(at, { text: value.slice(0, MAX_TEXT), number: false, style });
        else {
          // Dates may also be written out.
          const number = kind === "d" ? Date.parse(/[Zz]$/.test(value) ? value : /T/.test(value) ? `${value}Z` : value) / 86_400_000 + 25_569 : Number(value);
          cells.set(at, Number.isFinite(number) ? { text: showNumber(number, look(style)?.format ?? 0, kind !== "d" && date1904), number: true, style } : { text: value, number: false, style });
        }
      }
      if (cells.size) rows.set(row, cells);
    }
    const end = xml.lastIndexOf("sheetData>"), tail = parseXml(end < 0 ? "" : xml.slice(end + 10));
    const cols = all(head, "col").map(({ attrs }) => ({ from: Number(attrs.min) - 1, to: Number(attrs.max) - 1, width: Number(attrs.width ?? 0), hidden: yes(attrs.hidden) }));
    const usual = all(head, "sheetFormatPr")[0]?.attrs, plain = Number(usual?.defaultColWidth ?? 0) || Number(usual?.baseColWidth ?? 8) + 0.7;
    const columnAt = (col: number) => cols.find(({ from, to }) => col >= from && col <= to);
    return {
      rows, hiddenRows, cut, empty, look,
      merges: all(tail, "mergeCell").flatMap(({ attrs }) => parseArea(attrs.ref ?? "") ?? []),
      // A column is measured in digits of the usual font, seven pixels each.
      widths: (col) => (columnAt(col)?.width || plain) * 7 * 0.75, hiddenCols: (col) => !!columnAt(col)?.hidden,
    };
  };
  const opened = new Map<number, Sheet>();
  return { names: sheets.map(({ name }) => name), hidden: sheets.map(({ hidden }) => hidden), open: (index) => { let sheet = opened.get(index); if (!sheet) opened.set(index, (sheet = readSheet(sheets[index].path))); return sheet; } };
}

/** Rows of text, such as those of a CSV file, as a workbook with one sheet. */
export function bookOfRows(rows: string[][], name: string): Book {
  const sheet: Sheet = {
    rows: new Map(rows.map((row, r) => [r, new Map(row.map((text, c) => [c, { text: text.trim(), number: /^[-+(₩$]?\s*[\d,]+(\.\d+)?\s*[%)]?$/.test(text.trim()), style: 0 }]))])),
    merges: [], widths: () => 0, hiddenRows: new Set(), hiddenCols: () => false, cut: false, empty: 0, look: () => null,
  };
  return { names: [name], hidden: [false], plain: true, open: () => sheet };
}

/** The part of a sheet that holds something, or null if nothing does. */
export function usedArea(sheet: Sheet): Area | null {
  let area: Area | null = null;
  for (const [row, cells] of sheet.rows) if (!sheet.hiddenRows.has(row)) for (const [col, { text }] of cells) {
    if (!text.trim() || sheet.hiddenCols(col)) continue;
    area = area ? { r0: Math.min(area.r0, row), c0: Math.min(area.c0, col), r1: Math.max(area.r1, row), c1: Math.max(area.c1, col) } : { r0: row, c0: col, r1: row, c1: col };
  }
  // Merged cells reach further than their text.
  if (area) for (const merge of sheet.merges) if (merge.r0 >= area.r0 && merge.r0 <= area.r1 && merge.c0 >= area.c0 && merge.c0 <= area.c1) { area.r1 = Math.max(area.r1, merge.r1); area.c1 = Math.max(area.c1, merge.c1); }
  return area;
}
/** Whether the area holds more text than a table can take. */
export function tooLong(sheet: Sheet, area: Area): boolean {
  let sum = 0;
  for (const [row, cells] of sheet.rows) if (row >= area.r0 && row <= area.r1) for (const [col, { text }] of cells) if (col >= area.c0 && col <= area.c1 && (sum += text.length) > MAX_LETTERS) return true;
  return false;
}
/** Rows and columns of an area that are not hidden. */
export function shownOf(sheet: Sheet, { r0, c0, r1, c1 }: Area): { rows: number[]; cols: number[] } {
  const rows: number[] = [], cols: number[] = [];
  for (let row = r0; row <= r1; row++) if (!sheet.hiddenRows.has(row)) rows.push(row);
  for (let col = c0; col <= c1; col++) if (!sheet.hiddenCols(col)) cols.push(col);
  return { rows, cols };
}

export interface TableOptions {
  /** Whether colours, lines and sizes come from the sheet. Otherwise the table looks like the others of the document. */
  look: boolean; header: boolean;
  /** Width in points that the table can take. */
  room: number;
}
export function sheetTable(sheet: Sheet, area: Area, { look, header, room }: TableOptions): Table {
  const { rows, cols } = shownOf(sheet, area);
  const merged = new Map<string, Area>(), covered = new Set<string>();
  for (const merge of sheet.merges) {
    const part = { rows: rows.flatMap((row, index) => (row >= merge.r0 && row <= merge.r1 ? [index] : [])), cols: cols.flatMap((col, index) => (col >= merge.c0 && col <= merge.c1 ? [index] : [])) };
    if (!part.rows.length || !part.cols.length || part.rows.length * part.cols.length === 1) continue;
    const [r0, c0] = [part.rows[0], part.cols[0]], [r1, c1] = [part.rows[part.rows.length - 1], part.cols[part.cols.length - 1]];
    if (part.rows.some((r) => part.cols.some((c) => covered.has(`${r},${c}`) || merged.has(`${r},${c}`)))) continue;
    for (const r of part.rows) for (const c of part.cols) covered.add(`${r},${c}`);
    covered.delete(`${r0},${c0}`);
    merged.set(`${r0},${c0}`, { r0, c0, r1, c1 });
  }
  const cellAt = (r: number, c: number) => sheet.rows.get(rows[r])?.get(cols[c]);
  const styleAt = (r: number, c: number) => { const cell = cellAt(r, c); return cell ? sheet.look(cell.style) : null; };
  // Numbers and dates have to stay in one line, and the letters of a document are often wider than those of a sheet.
  const need = cols.map((col, c) => Math.min(room / 3, rows.reduce((most, row, r) => {
    const cell = sheet.rows.get(row)?.get(col);
    if (!cell?.number || covered.has(`${r},${c}`) || merged.has(`${r},${c}`)) return most;
    const size = (look && sheet.look(cell.style)?.size) || 10;
    return Math.max(most, [...cell.text].reduce((sum, char) => sum + (char > "\u2000" ? 1 : /[\s.,:]/.test(char) ? 0.4 : 0.58), 0) * size + 13);
  }, 0)));
  const widths = cols.map((col, c) => { const width = sheet.widths(col); return width ? Math.max(width, need[c]) : 0; }), total = widths.reduce((sum, one) => sum + one, 0);
  // Wide sheets get smaller letters along with their columns, as far as they can still be read.
  const scale = look && total > room ? room / total : 1;
  let lined = false;
  const cells: TableCell[] = [];
  rows.forEach((_, r) => cols.forEach((_, c) => {
    if (covered.has(`${r},${c}`)) return;
    const span = merged.get(`${r},${c}`), r1 = span?.r1 ?? r, c1 = span?.c1 ?? c;
    // The text of a merged cell stands in its first cell, which may be hidden or outside.
    const source = span && !cellAt(r, c)?.text ? sheet.merges.find((one) => rows[r] >= one.r0 && rows[r] <= one.r1 && cols[c] >= one.c0 && cols[c] <= one.c1) : undefined;
    const cell = (source && sheet.rows.get(source.r0)?.get(source.c0)) ?? cellAt(r, c), style = cell ? sheet.look(cell.style) : null, end = styleAt(r1, c1) ?? style;
    const first = header && r === 0, usual = cell?.centered || first ? "CENTER" : cell?.number ? "RIGHT" : "LEFT";
    const char = look && style ? { ...plainChar, bold: style.bold, italic: style.italic, underline: style.underline, strike: style.strike, color: style.color, size: style.size ? Math.max(Math.min(6.5, style.size), Math.round(style.size * scale * 2) / 2) : 0 } : first && !look ? { ...plainChar, bold: true } : plainChar;
    const box: Box = look ? { ...(style?.box ?? NO_BOX), right: end?.box.right ?? null, bottom: end?.box.bottom ?? null } : first ? { ...GRID, fill: "#e9edf8" } : GRID;
    if (box.left || box.right || box.top || box.bottom) lined = true;
    const lines = (cell?.text ?? "").replace(/\r\n?/g, "\n").split("\n");
    cells.push({
      row: r, col: c, rows: r1 - r + 1, cols: c1 - c + 1, width: widths.slice(c, c1 + 1).reduce((sum, one) => sum + one, 0) * (look || !total ? 1 : Math.max(1, room / total)), height: look ? (char.size || 11) * 1.2 + 6 : 0, box, header: first, valign: (look && style?.valign) || "CENTER",
      blocks: !cell?.text.trim() ? [] : lines.map((line) => makePara(line.trim() ? [makeText(line.trim(), char)] : [], { align: (look && style?.align) || usual, char, line: { exact: false, value: look ? 120 : 0 } })),
    });
  }));
  // The lines that Excel shows on screen are not part of the cells, but a table without any is hard to read.
  if (!lined) for (const cell of cells) cell.box = { ...GRID, fill: cell.box.fill };
  return { kind: "table", rows: rows.length, cols: cols.length, cells, align: "LEFT", framed: false };
}
