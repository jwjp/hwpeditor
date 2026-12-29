import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { toDocx } from "../src/convert/docx.ts";
import { toLatex } from "../src/convert/equation.ts";
import { toMarkdown } from "../src/convert/markdown.ts";
import { asideOf, linesOf, numeral, readModel } from "../src/convert/model.ts";
import { parseXml } from "../src/convert/xml.ts";

const header = `<hh:head xmlns:hh="h" xmlns:hc="c"><hh:refList><hh:fontfaces><hh:fontface lang="HANGUL"><hh:font id="0" face="함초롬바탕"/></hh:fontface></hh:fontfaces>
<hh:borderFills><hh:borderFill id="1"><hh:leftBorder type="SOLID" width="0.12 mm" color="#000000"/></hh:borderFill></hh:borderFills>
<hh:charProperties><hh:charPr id="0" height="1000" textColor="#000000"><hh:fontRef hangul="0"/></hh:charPr><hh:charPr id="1" height="1000" textColor="#FF0000"><hh:fontRef hangul="0"/><hh:bold/></hh:charPr></hh:charProperties>
<hh:numberings><hh:numbering id="1"><hh:paraHead level="1" start="1" numFormat="DIGIT">^1.</hh:paraHead><hh:paraHead level="2" start="1" numFormat="HANGUL_SYLLABLE">^2.</hh:paraHead></hh:numbering></hh:numberings>
<hh:paraProperties><hh:paraPr id="0"><hh:align horizontal="LEFT"/><hh:heading type="NONE" idRef="0" level="0"/></hh:paraPr><hh:paraPr id="1"><hh:heading type="NUMBER" idRef="1" level="0"/></hh:paraPr><hh:paraPr id="2"><hh:heading type="NUMBER" idRef="1" level="1"/></hh:paraPr></hh:paraProperties></hh:refList></hh:head>`;
const p = (inner: string, look = 0) => `<hp:p paraPrIDRef="${look}" styleIDRef="0">${inner}</hp:p>`;
const run = (inner: string, char = 0) => `<hp:run charPrIDRef="${char}">${inner}</hp:run>`;
const t = (text: string, char = 0) => run(`<hp:t>${text}</hp:t>`, char);
const cell = (row: number, col: number, text: string, cols = 1) => `<hp:tc borderFillIDRef="1"><hp:subList>${p(t(text))}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="${cols}" rowSpan="1"/><hp:cellSz width="${5000 * cols}" height="1000"/></hp:tc>`;
const file = (body: string) => readModel(zipSync({ "Contents/header.xml": strToU8(header), "Contents/section0.xml": strToU8(`<?xml version="1.0"?><hs:sec xmlns:hs="s" xmlns:hp="p">${body}</hs:sec>`) }));

describe("reading HWPX", () => {
  it("reads XML", () => expect(parseXml('<a:b c="1 &amp; 2"><d/>x &lt; y&#44032;</a:b>').children[0]).toEqual({ tag: "b", attrs: { c: "1 & 2" }, children: [{ tag: "d", attrs: {}, children: [] }, "x < y가"] }));
  it("counts lists and levels", () => {
    const model = file(p(t("하나"), 1) + p(t("안"), 2) + p(t("둘"), 1) + p(t("안"), 2));
    expect(linesOf(model)).toEqual(["1. 하나", "가. 안", "2. 둘", "가. 안"]);
  });
  it("puts captions next to their object", () => {
    const table = (side: string) => file(p(run(`<hp:tbl rowCnt="1" colCnt="1"><hp:caption side="${side}"><hp:subList>${p(t("표 1"))}</hp:subList></hp:caption><hp:tr>${cell(0, 0, "칸")}</hp:tr></hp:tbl>`)));
    expect([linesOf(table("TOP")), linesOf(table("BOTTOM"))]).toEqual([["표 1", "칸"], ["칸", "표 1"]]);
  });
  it("writes numbers in many ways", () => expect(["DIGIT", "ROMAN_CAPITAL", "LATIN_SMALL", "CIRCLED_DIGIT", "HANGUL_SYLLABLE", "HANGUL_JAMO"].map((format) => numeral(format, 4))).toEqual(["4", "IV", "d", "④", "라", "ㄹ"]));
  it("keeps notes apart from the text", () => {
    const model = file(p(run(`<hp:t>본문</hp:t><hp:ctrl><hp:footNote><hp:subList>${p(t("각주"))}</hp:subList></hp:footNote></hp:ctrl><hp:t> 끝</hp:t>`)));
    expect([linesOf(model), asideOf(model)]).toEqual([["본문 끝"], ["각주"]]);
  });
});

describe("Markdown", () => {
  it("writes lists, looks and what only looks like Markdown", () => {
    expect(toMarkdown(file(p(run("<hp:t>별 * 과 </hp:t>") + t("진하게 ", 1) + t("끝")) + p(t("하나"), 1) + p(t("안"), 2) + p(t("1. 그냥 글")))).text).toBe("별 \\* 과 **진하게** 끝\n\n1. 하나\n    - 가. 안\n\n1\\. 그냥 글\n");
  });
  it("writes merged tables as HTML", () => {
    const table = (cells: string, rows: number) => p(run(`<hp:tbl rowCnt="${rows}" colCnt="2"><hp:tr>${cells}</hp:tr></hp:tbl>`));
    expect(toMarkdown(file(table(cell(0, 0, "가") + cell(0, 1, "나|다"), 1))).text).toBe("| 가 | 나\\|다 |\n| --- | --- |\n");
    expect(toMarkdown(file(table(cell(0, 0, "가&lt;", 2) + cell(1, 0, "나") + cell(1, 1, "다"), 2))).text).toContain('<td colspan="2">가&lt;</td>');
  });
  it("writes equations as LaTeX", () => {
    expect(toLatex("x = {-b +- sqrt {b^2 -4ac}} over {2a}")).toBe("x = \\frac{- b \\pm \\sqrt{b^{2} - 4 ac}}{2 a}");
    expect(toLatex("sum _{i=1} ^{n} alpha_i <= inf")).toBe("\\sum_{i = 1}^{n} \\alpha_{i} \\le \\infty");
    expect(toLatex("pmatrix{a & b # c & d}")).toBe("\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}");
  });
});

describe("DOCX", () => {
  it("writes well-formed parts that refer to each other", async () => {
    const note = `<hp:ctrl><hp:footNote><hp:subList>${p(t("각주 &amp; 끝"))}</hp:subList></hp:footNote></hp:ctrl>`;
    const link = `<hp:ctrl><hp:fieldBegin id="7" type="HYPERLINK"><hp:parameters><hp:stringParam name="Command">https\\://jiwon.io/?a=1&amp;b;1;0;0;</hp:stringParam></hp:parameters></hp:fieldBegin></hp:ctrl><hp:t>누르기</hp:t><hp:ctrl><hp:fieldEnd beginIDRef="7"/></hp:ctrl>`;
    const files = unzipSync(await toDocx(file(p(run(`<hp:t>글</hp:t>${note}${link}`)) + p(t("하나"), 1) + p(run(`<hp:tbl rowCnt="1" colCnt="2"><hp:tr>${cell(0, 0, "넓게", 2)}</hp:tr></hp:tbl>`))), "제목 <1>"));
    const read = (name: string) => strFromU8(files[name]);
    const main = read("word/document.xml");
    expect(main).toContain('<w:gridSpan w:val="2"/>');
    expect(main).toContain('<w:footnoteReference w:id="1"/>');
    expect(read("word/footnotes.xml")).toContain("각주 &amp; 끝");
    expect(read("word/_rels/document.xml.rels")).toContain('Target="https://jiwon.io/?a=1&amp;b"');
    expect(read("docProps/core.xml")).toContain("제목 &lt;1&gt;");
    // Every relation that is used exists, and every tag is closed.
    for (const [, id] of main.matchAll(/r:(?:id|embed)="(\w+)"/g)) expect(read("word/_rels/document.xml.rels")).toContain(`Id="${id}"`);
    for (const [name, bytes] of Object.entries(files)) {
      const open: string[] = [];
      for (const [, close, tag, self] of strFromU8(bytes).matchAll(/<(\/)?([\w:]+)[^>]*?(\/)?>/g)) if (close) expect(open.pop(), name).toBe(tag); else if (!self) open.push(tag);
      expect(open, name).toEqual([]);
    }
  });
  it("leaves out links that could run something", async () => {
    const link = `<hp:ctrl><hp:fieldBegin id="7" type="HYPERLINK"><hp:parameters><hp:stringParam name="Command">javascript\\:alert(1);1;0;0;</hp:stringParam></hp:parameters></hp:fieldBegin></hp:ctrl><hp:t>누르기</hp:t>`;
    const model = file(p(run(link)));
    expect(strFromU8(unzipSync(await toDocx(model, ""))["word/_rels/document.xml.rels"])).not.toContain("javascript");
    expect(toMarkdown(model).text).toBe("누르기\n");
  });
});
