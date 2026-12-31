import { bookOfRows, MAX_ROWS, readBook, showNumber, shownOf, usedArea, type Area, type Book, type Cell, type Sheet } from "./from-xlsx.ts";
import { decodeText } from "./from-text.ts";
import { parseRows } from "../io/merge.ts";

export type SheetKind = "xlsx" | "xls" | "csv";

export async function openBook(bytes: Uint8Array, kind: SheetKind, name: string): Promise<Book> {
  if (kind === "csv") return bookOfRows(parseRows(decodeText(bytes).replace(/^\uFEFF/, "")), name);
  return kind === "xlsx" ? readBook(bytes) : readOldBook(bytes);
}

/** Formats that the reader has put in American words for a number of the file. */
const LOCAL: Record<string, number> = { "m/d/yy": 14, "m/d/yy h:mm": 22 };
/** XLS and XLSB files. Of these only the values are read, not how they look. */
export async function readOldBook(bytes: Uint8Array): Promise<Book> {
  const { default: XLSX } = await import("../vendor/xlsx.js");
  const book = XLSX.read(bytes, { type: "array", dense: true, cellNF: true, cellHTML: false, cellText: false, cellStyles: true, sheetRows: MAX_ROWS + 1 });
  // Sheets with only a chart hold no cells.
  const names = book.SheetNames.filter((name) => { const kind = book.Sheets[name]?.["!type"]; return !kind || kind === "sheet"; });
  if (!names.length) throw new Error("The workbook has no sheets");
  const date1904 = !!book.Workbook?.WBProps?.date1904, opened = new Map<number, Sheet>();
  const read = (name: string): Sheet => {
    const sheet = book.Sheets[name], rows = new Map<number, Map<number, Cell>>(), data = sheet["!data"] ?? [];
    let empty = 0;
    data.slice(0, MAX_ROWS).forEach((line, row) => {
      const cells = new Map<number, Cell>();
      line?.forEach((cell, col) => {
        if (!cell) return;
        const { t, v, z, f } = cell;
        if (f && v === undefined) empty++;
        if (v === undefined || t === "z") return;
        if (t === "n" && typeof v === "number") cells.set(col, { text: showNumber(v, LOCAL[String(z)] ?? z ?? 0, date1904), number: true, style: 0 });
        else if (t === "b") cells.set(col, { text: v ? "TRUE" : "FALSE", number: false, style: 0, centered: true });
        else if (t === "e") cells.set(col, { text: cell.w ?? "#N/A", number: false, style: 0, centered: true });
        else cells.set(col, { text: String(v).slice(0, 32_767), number: false, style: 0 });
      });
      if (cells.size) rows.set(row, cells);
    });
    return {
      rows, empty, cut: data.length > MAX_ROWS, look: () => null,
      merges: (sheet["!merges"] ?? []).map(({ s, e }) => ({ r0: s.r, c0: s.c, r1: e.r, c1: e.c })),
      widths: (col) => (sheet["!cols"]?.[col]?.wpx ?? 64) * 0.75,
      hiddenRows: new Set((sheet["!rows"] ?? []).flatMap((row, index) => (row?.hidden ? [index] : []))), hiddenCols: (col) => !!sheet["!cols"]?.[col]?.hidden,
    };
  };
  return {
    names, plain: true, hidden: names.map((name) => !!book.Workbook?.Sheets?.[book.SheetNames.indexOf(name)]?.Hidden),
    open: (index) => { let sheet = opened.get(index); if (!sheet) opened.set(index, (sheet = read(names[index]))); return sheet; },
  };
}

const textAt = (sheet: Sheet, row: number, col: number) => (sheet.rows.get(row)?.get(col)?.text ?? "").trim();
/** The rows of the sheet whose headings fit the fields best, with the headings first. Above them may stand a title. */
export function recordsOf(book: Book, fields: string[]): string[][] | null {
  let best: { sheet: Sheet; area: Area; row: number; count: number } | null = null;
  book.names.forEach((_, index) => {
    if (book.hidden[index]) return;
    const sheet = book.open(index), area = usedArea(sheet);
    if (!area) return;
    const { rows, cols } = shownOf(sheet, { ...area, r1: Math.min(area.r1, area.r0 + 50), c1: Math.min(area.c1, area.c0 + 500) });
    for (const row of rows.slice(0, 20)) {
      const heads = new Set(cols.map((col) => textAt(sheet, row, col))), count = fields.filter((field) => heads.has(field)).length;
      if (count > (best?.count ?? 0)) best = { sheet, area, row, count };
    }
  });
  if (!best) return null;
  const { sheet, area, row } = best as { sheet: Sheet; area: Area; row: number };
  const { rows, cols } = shownOf(sheet, { ...area, r0: row, c1: Math.min(area.c1, area.c0 + 500) });
  return rows.map((one) => cols.map((col) => textAt(sheet, one, col))).filter((line) => line.some(Boolean));
}
