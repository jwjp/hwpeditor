import { HwpDocument } from "@rhwp/core";
import { cleanHwpx } from "./hwpx.ts";
import { mendHwp, mendHwpx } from "./mend.ts";
import { refreshPreview, type Preview } from "./preview.ts";

export type Format = "hwp" | "hwpx";
export interface Written { bytes: Uint8Array; losses: number }

const SAMPLE = 40;
/** What stands on the pages, for up to `SAMPLE` pages spread over the document. */
function pageTexts(raw: HwpDocument): string[] {
  const count = raw.pageCount();
  const step = Math.max(1, count / SAMPLE);
  const texts = [String(count)];
  for (let page = 0; page < count; page += step) texts.push(raw.getPageText(Math.floor(page)).replace(/\s/g, ""));
  return texts;
}

function exportWith(raw: HwpDocument, format: Format, password?: string): Written {
  const report = format === "hwp"
    ? password ? raw.exportHwpWithPasswordAndReport(password) : raw.exportHwpWithReport()
    : password ? raw.exportHwpxWithPasswordAndReport(password) : raw.exportHwpxWithReport();
  try {
    const loss = JSON.parse(report.contentLoss() || "{}") as { items?: unknown[]; losses?: unknown[]; count?: number };
    if (!report.hasBytes()) throw new Error("unsupported");
    return { bytes: report.takeBytes(), losses: loss.count ?? loss.items?.length ?? loss.losses?.length ?? 0 };
  } finally {
    report.free();
  }
}

/**
 * Writes the document. New text can leave line positions that move the page breaks of the saved
 * file (see `cleanLines`). HWPX files can be cleaned directly; HWP files are written from a cleaned
 * copy. Whichever file shows the pages as they are now is used. Files with a password take long to
 * make and to open, so the choice is made with files without one.
 */
function writePages(raw: HwpDocument, format: Format, password: string | undefined, preview: Preview): Written {
  const throughCopy = (clean: boolean, lock?: string): Written => {
    const file = raw.exportHwpx();
    // In a HWPX file with a password the preview cannot be changed afterwards.
    const copy = new HwpDocument(refreshPreview(clean ? cleanHwpx(file) : file, "hwpx", preview));
    try { return exportWith(copy, format, lock); } finally { copy.free(); }
  };
  const direct = exportWith(raw, format);
  const pages = pageTexts(raw);
  /** The number of pages that differ after opening the file again. */
  const moved = (file: Uint8Array) => {
    const copy = new HwpDocument(file);
    try {
      const now = pageTexts(copy);
      return now[0] === pages[0] ? pages.filter((text, index) => text !== now[index]).length : Infinity;
    } finally { copy.free(); }
  };
  let best = direct.bytes, clean = false;
  try {
    // Other programs trust the positions in HWPX more than this engine does, so there the cleaned file is better in a tie.
    const before = moved(direct.bytes);
    if (format === "hwpx" || before) {
      const other = format === "hwpx" ? cleanHwpx(direct.bytes) : throughCopy(true).bytes;
      if (other !== direct.bytes) {
        const after = moved(other);
        clean = format === "hwpx" ? after <= before : after < before;
        if (clean) best = other;
      }
    }
  } catch (error) { console.warn(error); }
  if (!password) return { ...direct, bytes: best };
  if (clean || format === "hwpx") return { ...direct, bytes: throughCopy(clean, password).bytes };
  // Records cannot be completed behind a password, but the engine keeps those that it has read.
  const whole = mendHwp(direct.bytes);
  if (whole === direct.bytes) return { ...direct, bytes: exportWith(raw, format, password).bytes };
  const copy = new HwpDocument(whole);
  try { return { ...direct, bytes: exportWith(copy, format, password).bytes }; } finally { copy.free(); }
}

export function plainText(raw: HwpDocument): string {
  const text = JSON.parse(raw.getTextFileUnicode() || '""') as string | { text?: string };
  return typeof text === "string" ? text : text.text ?? "";
}

/** `image` is a picture of the first page. With a password, nothing is shown before the file is open. */
export function writeDocument(raw: HwpDocument, format: Format, password?: string, image: Uint8Array | null = null): Written {
  const preview = password ? { text: "", image: null } : { text: plainText(raw), image };
  const { bytes, losses } = writePages(raw, format, password, preview);
  if (password) return { bytes: format === "hwpx" ? bytes : refreshPreview(bytes, format, preview), losses };
  return { bytes: refreshPreview(format === "hwp" ? mendHwp(bytes) : mendHwpx(bytes), format, preview), losses };
}
