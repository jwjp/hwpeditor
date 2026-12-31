import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { initSync } from "@rhwp/core";
import { strToU8, zipSync } from "fflate";
import { buildDocument, buildInSteps, insertModel } from "../src/convert/build.ts";
import { fromDocx } from "../src/convert/from-docx.ts";
import { fromLatex } from "../src/convert/from-latex.ts";
import { fromMarkdown } from "../src/convert/from-markdown.ts";
import { decodeText, fromText, looksLikeMarkdown } from "../src/convert/from-text.ts";
import { readModel, type Block, type Model, type Para, type Table } from "../src/convert/model.ts";
import { Doc } from "../src/engine/doc.ts";

beforeAll(() => {
  Object.assign(globalThis, { measureTextWidth: (font: string, text: string) => text.length * (parseFloat(/([\d.]+)px/.exec(font)?.[1] ?? "10") * 0.8) });
  initSync({ module: readFileSync("node_modules/@rhwp/core/rhwp_bg.wasm") });
});
/** What stands in the document after building it and reading it back. */
function through(model: Model): { model: Model; blocks: Block[]; doc: Doc; lost: number } {
  const { raw, lost } = buildDocument(model);
  const again = readModel(raw.exportHwpx());
  return { model: again, blocks: again.sections.flatMap(({ blocks }) => blocks), doc: new Doc(raw), lost };
}
const textOf = (block: Block): string => (block.kind === "para" ? block.inlines.map((one) => (one.kind === "text" ? one.text : "")).join("") : block.cells.map(({ blocks }) => blocks.map(textOf).join("/")).join("|"));
const paras = (blocks: Block[]) => blocks.filter((one): one is Para => one.kind === "para");
const tables = (blocks: Block[]) => blocks.filter((one): one is Table => one.kind === "table");

describe("Markdown", () => {
  const source = "# 제목\n\n본문 **굵게** 그리고 [링크](https://example.com/a).\n\n- 하나\n  - 안쪽\n- 둘\n\n1. 첫째\n2. 둘째\n\n| 이름 | 값 |\n|---|--:|\n| 가 | 1 |\n\n```js\nlet a = 1;\nlet b;\n```\n\n$$\\frac{a}{b}$$\n\n각주[^1] 끝\n\n[^1]: 각주 내용\n";
  it("keeps headings, lists, tables, links, formulas and notes", () => {
    const { blocks, doc, lost } = through(fromMarkdown(source));
    expect(lost).toBe(0);
    expect(doc.outline()).toMatchObject([{ level: 1, title: "제목", number: "" }]);
    const list = paras(blocks);
    expect(list.map(textOf).filter(Boolean)).toEqual(["제목", "본문 굵게 그리고 링크.", "하나", "안쪽", "둘", "첫째", "둘째", "각주 끝"]);
    const bold = list[1].inlines.find((one) => one.kind === "text" && one.text === "굵게");
    expect(bold).toMatchObject({ char: { bold: true } });
    expect(list[1].inlines.find((one) => one.kind === "text" && one.link)).toMatchObject({ text: "링크", link: "https://example.com/a" });
    expect(list.filter(({ head, outline }) => head && !outline).map(({ head }) => [head!.kind, head!.level])).toEqual([["bullet", 0], ["bullet", 1], ["bullet", 0], ["number", 0], ["number", 0]]);
    expect(tables(blocks).map(textOf)).toEqual(["이름|값|가|1", "let a = 1;/let b;"]);
    expect(list.flatMap(({ inlines }) => inlines).filter(({ kind }) => kind !== "text")).toMatchObject([{ kind: "equation", script: "{{a} over {b}}" }, { kind: "note" }]);
  });
  it("tells Markdown from ordinary text", () => {
    expect(looksLikeMarkdown(source)).toBe(true);
    expect(looksLikeMarkdown("## 요약\n\n- 하나\n- 둘")).toBe(true);
    for (const text of ["안녕하세요.\n- 하나\n- 둘", "가격은 $5에서 $10입니다.", "a * b * c", "1. 첫째\n2. 둘째"]) expect(looksLikeMarkdown(text)).toBe(false);
  });
  it("leaves money alone", () => { expect(textOf(fromMarkdown("$5 and $10 or US$3").sections[0].blocks[0])).toBe("$5 and $10 or US$3"); });
  it("does not make links that run something", () => { expect(JSON.stringify(fromMarkdown("[a](javascript:alert(1))"))).not.toContain("javascript"); });
});

describe("LaTeX", () => {
  it.each([
    ["x^2 + y_1", "x^{2} + y_{1}"], ["\\frac{1}{2}", "{{1} over {2}}"], ["\\sqrt[3]{x}", "root {3} of {x}"], ["\\sum_{i=1}^{n} i", "sum_{i = 1}^{n} i"],
    ["\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", "{pmatrix{a & b # c & d}}"], ["\\left( x \\right)", "left ( x right )"], ["\\alpha \\le \\Omega", "alpha <= OMEGA"], ["90^\\circ", "90 deg"],
  ])("%s", (tex, script) => expect(fromLatex(tex)).toBe(script));
  it("ends on broken input", () => { for (const tex of ["\\frac{", "}}}", "\\begin{matrix}", "\\left", "^", "\\sqrt["]) expect(typeof fromLatex(tex)).toBe("string"); });
});

describe("text", () => {
  it("reads the encodings of Korea", () => {
    expect(decodeText(new Uint8Array([0xb0, 0xa1]))).toBe("가");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x00, 0xac]))).toBe("\uFEFF가".slice(-1));
    expect(through(fromText("가\r\n\r\n나\n")).blocks.map(textOf)).toEqual(["가", "", "나"]);
  });
});

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const word = (body: string, more: Record<string, string> = {}) => zipSync(Object.fromEntries(Object.entries({ "word/document.xml": `<w:document ${W}><w:body>${body}</w:body></w:document>`, ...more }).map(([name, xml]) => [name, strToU8(xml)])));
const P = (text: string, props = "") => `<w:p><w:pPr>${props}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

describe("Word", () => {
  it("numbers headings the way Word does", () => {
    const lvl = (n: number, text: string) => `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="${text}"/></w:lvl>`;
    const bytes = word([P("개요", '<w:pStyle w:val="H1"/>'), P("배경", '<w:pStyle w:val="H2"/>'), P("목적", '<w:pStyle w:val="H2"/>'), P("결론", '<w:pStyle w:val="H1"/>'), P("끝", '<w:pStyle w:val="H2"/>')].join(""), {
      "word/styles.xml": `<w:styles ${W}><w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="H2"><w:name w:val="heading 2"/><w:basedOn w:val="H1"/><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>`,
      "word/numbering.xml": `<w:numbering ${W}><w:abstractNum w:abstractNumId="0">${lvl(0, "%1.")}${lvl(1, "%1.%2")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    });
    const { doc, blocks } = through(fromDocx(bytes));
    expect(doc.outline().map(({ level, title }) => [level, title])).toEqual([[1, "1. 개요"], [2, "1.1 배경"], [2, "1.2 목적"], [1, "2. 결론"], [2, "2.1 끝"]]);
    expect(paras(blocks)[0].inlines[0]).toMatchObject({ char: { bold: true, size: 16 } });
  });
  it("keeps merged cells, borders and fills", () => {
    const tc = (text: string, props = "") => `<w:tc><w:tcPr>${props}</w:tcPr>${P(text)}</w:tc>`;
    const bytes = word(`<w:tbl><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => `<w:${side} w:val="single" w:sz="8" w:color="FF0000"/>`).join("")}</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${tc("A", '<w:gridSpan w:val="2"/><w:shd w:fill="DDEEFF"/>')}${tc("B", '<w:vMerge w:val="restart"/>')}</w:tr><w:tr>${tc("C")}${tc("D")}${tc("", "<w:vMerge/>")}</w:tr></w:tbl>${P("뒤")}`);
    const { blocks } = through(fromDocx(bytes));
    const [table] = tables(blocks);
    expect(table.cells.map(({ row, col, rows, cols, blocks: inner }) => [row, col, rows, cols, inner.map(textOf).join("")])).toEqual([[0, 0, 1, 2, "A"], [0, 2, 2, 1, "B"], [1, 0, 1, 1, "C"], [1, 1, 1, 1, "D"]]);
    expect(table.cells[0].box).toMatchObject({ fill: "#ddeeff", left: { color: "#ff0000" } });
    expect(table.cells[1].width).toBeCloseTo(200, 0);
    expect(textOf(blocks[blocks.length - 1])).toBe("뒤");
  });
  it("reads fields, links, tracked changes, breaks and formulas", () => {
    const run = (inner: string) => `<w:r>${inner}</w:r>`;
    const bytes = word(`<w:p>${run('<w:fldChar w:fldCharType="begin"/>')}${run('<w:instrText> HYPERLINK "https://example.com/x" </w:instrText>')}${run('<w:fldChar w:fldCharType="separate"/>')}${run("<w:t>주소</w:t>")}${run('<w:fldChar w:fldCharType="end"/>')}<w:del><w:r><w:delText>지움</w:delText></w:r></w:del><w:ins>${run("<w:t> 더함</w:t>")}</w:ins></w:p><w:p>${run('<w:t>앞</w:t><w:br w:type="page"/><w:t>뒤</w:t>')}</w:p><w:p><m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>β</m:t></m:r></m:den></m:f></m:oMath></w:p>`);
    const { blocks, doc } = through(fromDocx(bytes));
    expect(blocks.map(textOf)).toEqual(["주소 더함", "앞", "뒤", ""]);
    expect(paras(blocks)[0].inlines[0]).toMatchObject({ link: "https://example.com/x" });
    expect(paras(blocks)[3].inlines[0]).toMatchObject({ kind: "equation", script: "{{a} over {beta}}" });
    expect(doc.raw.pageCount()).toBe(2);
  });
  it("keeps sections, headers and page numbers", () => {
    const page = (w: number, h: number) => `<w:sectPr><w:footerReference w:type="default" r:id="f"/><w:pgSz w:w="${w}" w:h="${h}"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440" w:header="720" w:footer="720"/></w:sectPr>`;
    const bytes = word(`${P("세로", page(11906, 16838))}${P("가로")}${page(16838, 11906)}`, {
      "word/_rels/document.xml.rels": '<Relationships><Relationship Id="f" Target="footer1.xml"/></Relationships>',
      "word/footer1.xml": `<w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">쪽 </w:t></w:r><w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`,
    });
    const { model } = through(fromDocx(bytes));
    expect(model.sections.map(({ width, height, blocks }) => [Math.round(width), Math.round(height), blocks.map(textOf).join()])).toEqual([[595, 842, "세로"], [842, 595, "가로"]]);
    expect(model.sections[0].footers[0].blocks.flatMap((one) => (one.kind === "para" ? one.inlines.map(({ kind }) => kind) : []))).toEqual(["text", "page"]);
  });
});

describe("putting content into a document", () => {
  const body = { t: "body", sec: 0 } as const;
  const start = (text: string) => { const { doc } = through(fromText(text)); return doc; };
  const lines = (doc: Doc) => Array.from({ length: doc.paraCount(body) }, (_, p) => doc.raw.getTextRange(0, p, 0, 500));
  it("keeps a piece of a line in the line", () => {
    const doc = start("앞뒤");
    const { end } = insertModel(doc, { ctx: body, p: 0, o: 1 }, fromMarkdown("**굵게**"));
    expect([lines(doc), end.o]).toEqual([["앞굵게뒤"], 3]);
  });
  it("splits a paragraph around several", () => {
    const doc = start("앞뒤\n끝");
    const { end } = insertModel(doc, { ctx: body, p: 0, o: 1 }, fromMarkdown("# 하나\n\n둘"));
    expect(lines(doc)).toEqual(["앞", "하나", "둘", "뒤", "끝"]);
    expect([end.p, end.o]).toEqual([3, 0]);
  });
  it("leaves no empty paragraph at the end of a paragraph", () => {
    const doc = start("앞\n끝");
    const { end } = insertModel(doc, { ctx: body, p: 0, o: 1 }, fromMarkdown("하나\n\n둘"));
    expect(lines(doc)).toEqual(["앞", "하나", "둘", "끝"]);
    expect([end.p, end.o]).toEqual([2, 1]);
  });
  it("counts headings along, except for those with numbers of their own", () => {
    const doc = start("글");
    insertModel(doc, { ctx: body, p: 0, o: 0 }, fromMarkdown("# 가\n\n글"));
    insertModel(doc, { ctx: body, p: 0, o: 0 }, fromMarkdown("# 1. 나\n\n글"));
    expect(doc.outline().map(({ title }) => title)).toEqual(["가"]);
  });
  it("works in cells, with tables and formulas in them", () => {
    const doc = start("글");
    insertModel(doc, { ctx: body, p: 0, o: 1 }, fromMarkdown("위\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |\n\n아래"));
    const p = lines(doc).findIndex((_, index) => { try { doc.raw.getTableDimensions(0, index, 0); return true; } catch { return false; } });
    const cell = { t: "cell", sec: 0, para: p, path: [{ controlIndex: 0, cellIndex: 3, cellParaIndex: 0 }] } as const;
    insertModel(doc, { ctx: cell, p: 0, o: 1 }, fromMarkdown("- 목록\n\n| 안 |\n|---|\n| 표 |\n\n$x^2$ 끝"));
    const [table] = tables(readModel(doc.raw.exportHwpx()).sections[0].blocks);
    const inner = table.cells[3].blocks;
    expect(inner.map(textOf).filter(Boolean)).toEqual(["2", "목록", "안|표", " 끝"]);
    expect(paras(inner).flatMap(({ inlines }) => inlines).find(({ kind }) => kind === "equation")).toMatchObject({ script: "x^{2}" });
  });
  it("joins the pieces of a long table", () => {
    const rows = 210, cols = 5;
    const cells = Array.from({ length: rows * cols }, (_, index) => ({ row: Math.floor(index / cols), col: index % cols, rows: 1, cols: 1, width: 60, height: 0, valign: "TOP", header: false, box: { left: null, right: null, top: null, bottom: null, fill: "" }, blocks: fromText(`${index}`).sections[0].blocks }));
    // One merged cell inside a piece, and one over the place where two of them meet.
    const merged = cells.filter(({ row, col }) => !(col === 0 && (row === 11 || row === 80)));
    for (const row of [10, 79]) merged.find((cell) => cell.row === row && cell.col === 0)!.rows = 2;
    const model = fromText("앞\n뒤");
    model.sections[0].blocks.splice(1, 0, { kind: "table", rows, cols, cells: merged, align: "LEFT", framed: false });
    const { blocks } = through(model);
    expect(blocks.map(({ kind }) => kind)).toEqual(["para", "table", "para"]);
    const [table] = tables(blocks);
    expect([table.rows, table.cols, table.cells.length]).toEqual([rows, cols, rows * cols - 2]);
    expect(table.cells.filter((cell) => cell.rows > 1).map(({ row }) => row)).toEqual([10, 79]);
    expect(textOf(table.cells[table.cells.length - 1].blocks[0])).toBe(String(rows * cols - 1));
  });
});

describe("what the engine has no direct way for", () => {
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (char) => char.charCodeAt(0));
  it("keeps notes and formulas in tables", () => {
    const { blocks, doc } = through(fromMarkdown("| 가[^1] | $\\frac{a}{b}$ |\n|---|---|\n| 나[^2] | 끝 |\n\n뒤\n\n[^1]: 첫 각주\n[^2]: 둘째 각주"));
    const [table] = tables(blocks), found = table.cells.flatMap((cell) => paras(cell.blocks)).flatMap(({ inlines }) => inlines);
    expect(found.flatMap((one) => (one.kind === "note" ? [one.blocks.map(textOf).join().trim()] : []))).toEqual(["첫 각주", "둘째 각주"]);
    expect(found.filter(({ kind }) => kind === "equation")).toMatchObject([{ script: "{{a} over {b}}" }]);
    // Nothing of the detour stays in the body.
    expect(paras(blocks).flatMap(({ inlines }) => inlines).map(({ kind }) => kind)).toEqual(["text"]);
    expect(doc.pageCount).toBe(1);
  });
  it("puts pictures into headers and footers", () => {
    const model = fromText("본문\n둘째"), picture = { kind: "image", name: "a.png", bytes: png, width: 60, height: 80, alt: "로고" } as const;
    const [first] = fromText("앞뒤").sections[0].blocks as Para[], [text] = first.inlines;
    if (text.kind !== "text") throw new Error();
    model.sections[0].headers.push({ apply: "BOTH", blocks: [{ ...first, inlines: [{ ...text, text: "앞" }, picture, { ...text, text: "뒤" }] }] });
    model.sections[0].footers.push({ apply: "BOTH", blocks: [{ ...first, inlines: [picture] }] });
    const { model: again, lost, blocks, doc } = through(model), [section] = again.sections;
    expect(lost).toBe(0);
    expect(paras(section.headers[0].blocks)[0].inlines).toMatchObject([{ text: "앞" }, { kind: "image", alt: "로고", width: 60, height: 80 }, { text: "뒤" }]);
    expect(paras(section.footers[0].blocks)[0].inlines.filter(({ kind }) => kind === "image")).toHaveLength(1);
    expect(blocks.map(textOf)).toEqual(["본문", "둘째"]);
    expect(section.margin.header).toBeGreaterThanOrEqual(80);
    expect([doc.pageCount, /<image/.test(doc.raw.renderPageSvg(0))]).toEqual([1, true]);
  });
  it("converts in steps that can be stopped", async () => {
    const model = fromText(Array.from({ length: 800 }, (_, index) => `${index}번째 줄`).join("\n")), parts: number[] = [];
    // Progress is told every 60 ms. With a clock of its own, the test does not depend on the speed of the computer.
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += 61));
    const whole = await buildInSteps(model, "", (part) => parts.push(part), () => false);
    expect(whole!.raw.getParagraphCount(0)).toBe(800);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts).toEqual([...parts].sort((a, b) => a - b));
    expect(await buildInSteps(model, "", () => {}, () => true)).toBeNull();
    clock.mockRestore();
  });
});
