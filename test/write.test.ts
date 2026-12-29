import { readFileSync } from "node:fs";
import { HwpDocument, initSync } from "@rhwp/core";
import { strFromU8, strToU8, unzipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";
import { zipDocument } from "../src/io/hwpx.ts";
import { plainText, writeDocument } from "../src/io/write.ts";

beforeAll(() => {
  (globalThis as Record<string, unknown>).measureTextWidth = (_: string, text: string) => [...text].length * 13;
  initSync({ module: readFileSync("node_modules/@rhwp/core/rhwp_bg.wasm") });
});
const utf16 = (text: string) => Buffer.from(text, "utf16le");
/** A document whose preview still shows text that is no longer in it, as after editing a file from Hangul. */
function stale() {
  const blank = HwpDocument.createEmpty();
  blank.createBlankDocument();
  blank.insertText(0, 0, 0, "지금 내용");
  const files = unzipSync(blank.exportHwpx());
  files["Preview/PrvText.txt"] = strToU8("옛 비밀 ".repeat(100));
  files["Preview/PrvImage.png"] = new Uint8Array(6000).fill(65);
  return new HwpDocument(zipDocument(files));
}

describe("saving", () => {
  it("renews the preview in the file", () => {
    const image = new Uint8Array(500).fill(66);
    const files = unzipSync(writeDocument(stale(), "hwpx", undefined, image).bytes);
    expect(strFromU8(files["Preview/PrvText.txt"])).toContain("지금 내용");
    expect(files["Preview/PrvImage.png"]).toEqual(image);
    const hwp = Buffer.from(writeDocument(stale(), "hwp", undefined, image).bytes);
    expect([hwp.includes(utf16("옛 비밀")), hwp.includes("A".repeat(100)), hwp.includes("B".repeat(500)), hwp.includes(utf16("지금 내용"))]).toEqual([false, false, true, true]);
  });
  it.each(["hwp", "hwpx"] as const)("shows nothing of a %s file with a password", (format) => {
    const bytes = Buffer.from(writeDocument(stale(), format, "hanpen1").bytes);
    expect([bytes.includes(utf16("지금 내용")), bytes.includes(utf16("옛 비밀")), bytes.includes("A".repeat(100))]).toEqual([false, false, false]);
    const again = HwpDocument.openWithPassword(bytes, "hanpen1");
    expect(plainText(again)).toContain("지금 내용");
    const files = unzipSync(again.exportHwpx());
    expect(strFromU8(files["Preview/PrvText.txt"])).not.toContain("비밀");
  });
  it.each([["hwp", undefined], ["hwp", "hanpen1"], ["hwpx", undefined], ["hwpx", "hanpen1"]] as const)("keeps the pages of a long %s file (password: %s)", (format, password) => {
    const raw = HwpDocument.createEmpty();
    raw.createBlankDocument();
    for (let index = 0; index < 150; index++) { raw.insertText(0, index, 0, `${index}번째 문단입니다. `.repeat(12)); raw.splitParagraph(0, index, raw.getParagraphLength(0, index)); }
    const start = performance.now();
    const { bytes } = writeDocument(raw, format, password);
    if (process.env.TIME) console.log(format, password, Math.round(performance.now() - start), "ms");
    const again = password ? HwpDocument.openWithPassword(bytes, password) : new HwpDocument(bytes);
    expect(again.pageCount()).toBe(raw.pageCount());
    expect(again.pageCount()).toBeGreaterThan(8);
  }, 30_000);
});
