import { HwpDocument } from "@rhwp/core";
import { cleanHwpx } from "./hwpx.ts";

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
 * file (see `cleanLines`). HWPX files can be cleaned directly; HWP files and files with a password
 * are written from a cleaned copy. Whichever file shows the pages as they are now is used.
 */
export function writeDocument(raw: HwpDocument, format: Format, password?: string): Written {
  const direct = exportWith(raw, format, password);
  const pages = pageTexts(raw);
  /** The number of pages that differ after opening the file again. */
  const moved = (file: Uint8Array) => {
    const copy = password ? HwpDocument.openWithPassword(file, password) : new HwpDocument(file);
    try {
      const now = pageTexts(copy);
      return now[0] === pages[0] ? pages.filter((text, index) => text !== now[index]).length : Infinity;
    } finally { copy.free(); }
  };
  const cleaned = (): Written => {
    if (format === "hwpx" && !password) return { ...direct, bytes: cleanHwpx(direct.bytes) };
    const copy = new HwpDocument(cleanHwpx(raw.exportHwpx()));
    try { return { ...exportWith(copy, format, password), losses: direct.losses }; } finally { copy.free(); }
  };
  try {
    if (format === "hwpx" && !password) {
      const clean = cleaned();
      // Other programs trust the positions more than this engine does, so the cleaned file is better in a tie.
      return clean.bytes === direct.bytes || moved(clean.bytes) <= moved(direct.bytes) ? clean : direct;
    }
    const before = moved(direct.bytes);
    if (!before) return direct;
    const clean = cleaned();
    return moved(clean.bytes) < before ? clean : direct;
  } catch (error) {
    console.warn(error);
    return direct;
  }
}
