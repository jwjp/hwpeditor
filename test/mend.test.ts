import { readFileSync } from "node:fs";
import { HwpDocument, initSync } from "@rhwp/core";
import { inflateSync, strFromU8, unzipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";
import { readCompound, writeCompound } from "../src/io/compound.ts";
import { mendHwp, mendXml } from "../src/io/mend.ts";
import { writeDocument } from "../src/io/write.ts";

beforeAll(() => {
  (globalThis as Record<string, unknown>).measureTextWidth = (_: string, text: string) => [...text].length * 13;
  initSync({ module: readFileSync("node_modules/@rhwp/core/rhwp_bg.wasm") });
});
/** A document with a bullet, a table and a header. */
function sample(): HwpDocument {
  const raw = HwpDocument.createEmpty();
  raw.createBlankDocument();
  raw.insertText(0, 0, 0, "첫 줄");
  raw.applyParaFormat(0, 0, JSON.stringify({ headType: "Bullet", numberingId: raw.ensureDefaultBullet("●") }));
  raw.splitParagraph(0, 0, 3);
  raw.createTable(0, 1, 0, 2, 2);
  raw.createHeaderFooter(0, true, 0);
  return raw;
}
function records(file: Uint8Array): [number, string, number][] {
  const found: [number, string, number][] = [];
  for (const [name, data] of readCompound(file)!.streams) {
    if (!/DocInfo|Section/.test(name)) continue;
    const stream = inflateSync(data), view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
    for (let at = 0; at < stream.length;) {
      const head = view.getUint32(at, true), long = head >>> 20 === 0xfff, start = at + (long ? 8 : 4), size = long ? view.getUint32(at + 4, true) : head >>> 20;
      found.push([head & 1023, (head & 1023) === 71 ? String.fromCharCode(...stream.subarray(start, start + 4)).split("").reverse().join("") : "", size]);
      at = start + size;
    }
  }
  return found.filter(([tag, kind]) => tag === 24 || ["tbl ", "head"].includes(kind));
}

describe("completing files", () => {
  it("writes the records as long as Hangul does", () => {
    const raw = sample();
    // If this fails, the engine may write them in full by now.
    expect(records(raw.exportHwp())).toEqual([[24, "", 24], [71, "head", 8], [71, "tbl ", 42]]);
    const { bytes } = writeDocument(raw, "hwp");
    expect(records(bytes)).toEqual([[24, "", 25], [71, "head", 12], [71, "tbl ", 46]]);
    expect(mendHwp(bytes)).toBe(bytes);
    const again = new HwpDocument(bytes);
    expect([again.getTextRange(0, 0, 0, 3), again.pageCount()]).toEqual(["첫 줄", raw.pageCount()]);
    // The engine keeps the full records when it saves the file again.
    expect(records(again.exportHwp())).toEqual(records(bytes));
  });
  it("completes them behind a password too", () => {
    const { bytes } = writeDocument(sample(), "hwp", "비밀1234");
    expect(() => new HwpDocument(bytes)).toThrow();
    expect(records(HwpDocument.openWithPassword(bytes, "비밀1234").exportHwp())).toEqual([[24, "", 25], [71, "head", 12], [71, "tbl ", 46]]);
  });
  it("writes compound files of any size", () => {
    const compound = readCompound(sample().exportHwp())!, name = "PrvImage", noise = (length: number) => Uint8Array.from({ length }, (_, index) => (index * 7919 + (index >> 8)) & 255);
    // Nothing, the limit between small and large streams, and more tables than the header has room for.
    for (const length of [0, 1, 64, 4095, 4096, 4097, 9_000_000]) {
      compound.streams.set(name, noise(length));
      const again = readCompound(writeCompound(compound))!;
      expect([...again.streams.keys()]).toEqual([...compound.streams.keys()]);
      for (const [key, data] of compound.streams) expect(Buffer.compare(again.streams.get(key)!, data), `${key} ${length}`).toBe(0);
    }
  });
  it("adds what is missing in HWPX", () => {
    expect(mendXml('<hp:ellipse id="1"><hp:sz width="1"/></hp:ellipse><hp:fieldBegin id="7" type="HYPERLINK"></hp:fieldBegin><hp:fieldEnd beginIDRef="7"/><hp:fieldEnd beginIDRef="8"/>'))
      .toBe('<hp:ellipse id="1" intervalDirty="0" hasArcPr="0" arcType="NORMAL"><hp:sz width="1" protect="0"/></hp:ellipse><hp:fieldBegin id="7" type="HYPERLINK" zorder="-1" fieldid="7"></hp:fieldBegin><hp:fieldEnd beginIDRef="7" fieldid="7"/><hp:fieldEnd beginIDRef="8"/>');
    const link = (command: string) => `<hp:fieldBegin id="1" type="HYPERLINK" zorder="-1" fieldid="1"><hp:parameters cnt="1" name=""><hp:stringParam name="Command">${command}</hp:stringParam></hp:parameters></hp:fieldBegin>`;
    expect(mendXml(link("https\\://a.kr/?q=$1&amp;b;1;0;0;"))).toContain('cnt="6" name=""><hp:integerParam name="Prop">0</hp:integerParam><hp:stringParam name="Command">https\\://a.kr/?q=$1&amp;b;1;0;0;</hp:stringParam><hp:stringParam name="Path">https://a.kr/?q=$1&amp;b</hp:stringParam>');
    expect(mendXml(link("?표시;0;0;0;"))).toContain('cnt="2" name=""><hp:integerParam');
    const raw = sample();
    raw.createShapeControl(JSON.stringify({ sectionIdx: 0, paraIdx: 0, charOffset: 1, width: 9000, height: 6000, horzOffset: 9000, vertOffset: 9000, treatAsChar: false, textWrap: "InFrontOfText", shapeType: "ellipse" }));
    const xml = strFromU8(unzipSync(writeDocument(raw, "hwpx").bytes)["Contents/section0.xml"]);
    expect(xml).toMatch(/<hp:ellipse [^>]*hasArcPr="0"/);
    expect(mendXml(xml)).toBe(xml);
  });
});
