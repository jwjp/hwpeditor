import { zipSync } from "fflate";
import type { Editor } from "../editor/editor.ts";
import { cleanHwpx } from "./hwpx.ts";
import { mendHwpx } from "./mend.ts";
import { refreshPreview } from "./preview.ts";
import { plainText } from "./write.ts";

/** Reads rows copied from a spreadsheet (tabs) or CSV, including quoted cells. */
export function parseRows(text: string): string[][] {
  const separator = text.slice(0, (text + "\n").indexOf("\n")).includes("\t") ? "\t" : ",";
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[at + 1] === '"') cell += text[++at];
      else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === separator) { rows[rows.length - 1].push(cell); cell = ""; }
    else if (char === "\n") { rows[rows.length - 1].push(cell); cell = ""; rows.push([]); }
    else if (char !== "\r") cell += char;
  }
  rows[rows.length - 1].push(cell);
  return rows.filter((row) => row.some((value) => value.trim()));
}

export const safeName = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/^[.\s]+/, "").trim().slice(0, 80);

/** Rows as text that `parseRows` reads back, and spreadsheets too. */
export const writeRows = (rows: string[][], separator: "\t" | ","): string => rows.map((row) => row.map((cell) => (/[\t\n\r",]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(separator)).join("\n");

/** One document per row, with the fields named in the first row filled in. Returns null if it was stopped. */
export async function mergeDocuments(editor: Editor, rows: string[][], base: string, progress: (part: number) => void = () => {}, stopped: () => boolean = () => false): Promise<Uint8Array | null> {
  if (editor.working) return null;
  const { raw } = editor.doc;
  const [names, ...records] = rows;
  const files: Record<string, Uint8Array> = {};
  // Tables hold more than the form asks for, and the engine refuses names that it does not know.
  const known = new Set(editor.doc.fields().map(({ name }) => name));
  editor.settle();
  const original = raw.saveSnapshot();
  editor.working = true;
  try {
    let last = performance.now();
    for (const [index, record] of records.entries()) {
      names.forEach((name, column) => {
        if (known.has(name.trim())) raw.setFieldValueByName(name.trim(), record[column] ?? "");
      });
      const label = safeName(record[0] ?? "");
      files[`${String(index + 1).padStart(3, "0")} ${base}${label ? ` - ${label}` : ""}.hwpx`] = refreshPreview(mendHwpx(cleanHwpx(raw.exportHwpx())), "hwpx", { text: plainText(raw), image: null });
      raw.restoreSnapshot(original);
      // The document is as it was before each pause, because it may be drawn then.
      if (performance.now() - last < 60) continue;
      progress((index + 1) / records.length);
      await new Promise((resolve) => setTimeout(resolve));
      if (stopped()) return null;
      last = performance.now();
    }
  } finally {
    raw.restoreSnapshot(original);
    raw.discardSnapshot(original);
    editor.working = false;
  }
  return zipSync(files, { level: 0 });
}
