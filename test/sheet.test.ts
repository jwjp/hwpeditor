import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { areaName, bookOfRows, parseArea, readBook, sheetTable, showNumber, tinted, usedArea } from "../src/convert/from-xlsx.ts";
import { caption, chartData, likeness, readCaption, type Recipe } from "../src/io/chart.ts";
import { workbook } from "./workbook.ts";

const textAt = (table: ReturnType<typeof sheetTable>, row: number, col: number) => table.cells.find((cell) => cell.row === row && cell.col === col)?.blocks.map((block) => (block.kind === "para" ? block.inlines.map((one) => (one.kind === "text" ? one.text : "")).join("") : "")).join("\n");
const cellOf = (table: ReturnType<typeof sheetTable>, row: number, col: number) => table.cells.find((cell) => cell.row === row && cell.col === col)!;

describe("numbers of a sheet", () => {
  it.each([
    [1234567.891, "#,##0", "1,234,568"], [0.256, "0.0%", "25.6%"], [-1500, "#,##0;△#,##0", "△1,500"], [46387, 14, "2026-12-31"], [46387, 'yyyy"년" m"월" d"일"', "2026년 12월 31일"], [46387, 31, "2026년 12월 31일"],
    [46387, "yyyy-mm-dd(aaa)", "2026-12-31(목)"], [46387, "aaaa", "목요일"], [46387, "[$-409]ddd", "Thu"], [0.625, "[$-412]AM/PM h:mm", "오후 3:00"], [0.25, "h:mm", "6:00"], [1.5, "[h]:mm", "36:00"],
    [12000, '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-', "12,000"], [3000, '"₩"#,##0', "₩3,000"], [0.1 + 0.2, 0, "0.3"],
  ])("shows %s as %s", (value, format, text) => { expect(showNumber(value, format)).toBe(text); });
  it("counts from 1904 where the file does", () => { expect(showNumber(46387 - 1462, "yyyy-mm-dd (aaa)", true)).toBe("2026-12-31 (목)"); });
});

describe("areas and colours", () => {
  it("reads and writes ranges", () => {
    expect(parseArea("b2:$AA$10")).toEqual({ r0: 1, c0: 1, r1: 9, c1: 26 });
    expect(areaName(parseArea("C3")!)).toBe("C3:C3");
    for (const wrong of ["", "1:2", "A0", "ZZZZ1", "A1:"]) expect(parseArea(wrong)).toBeNull();
  });
  it("shades the colours of a theme", () => {
    expect(tinted("4472c4", 0.8).toUpperCase()).toBe("DAE3F3");
    expect(tinted("ffffff", -0.5)).toBe("808080");
    expect(tinted("4472c4", 0)).toBe("4472c4");
  });
});

describe("a workbook", () => {
  const book = readBook(workbook());
  it("lists its sheets", () => { expect(book.names).toEqual(["매출", "숨김"]); expect(book.hidden).toEqual([false, true]); });
  it("becomes a table with its look", () => {
    const sheet = book.open(0), area = usedArea(sheet)!;
    expect(areaName(area)).toBe("A1:D5");
    const table = sheetTable(sheet, area, { look: true, header: true, room: 400 });
    // The hidden row and column are gone.
    expect([table.rows, table.cols]).toEqual([4, 3]);
    expect(textAt(table, 0, 0)).toBe("분기별 매출");
    expect(cellOf(table, 0, 0)).toMatchObject({ cols: 3, rows: 1, box: { fill: "#ffff00" } });
    expect(textAt(table, 2, 1)).toBe("1,200");
    expect(textAt(table, 3, 2)).toBe("2026-12-31");
    expect(cellOf(table, 2, 1).blocks[0]).toMatchObject({ align: "RIGHT", char: { bold: true, color: "#c00000", size: 12 } });
    expect(textAt(table, 2, 0)).toBe("1분기\n(잠정)");
    expect(sheet.empty).toBe(1);
  });
  it("can also look like the tables of a document", () => {
    const table = sheetTable(book.open(0), parseArea("A2:C4")!, { look: false, header: true, room: 400 });
    expect(cellOf(table, 0, 0)).toMatchObject({ header: true, box: { fill: "#e9edf8" } });
    expect(cellOf(table, 1, 1).blocks[0]).toMatchObject({ char: { bold: false, color: "" } });
  });
  it("makes room for numbers and dates", () => {
    const sheet = book.open(0), widths = sheetTable(sheet, parseArea("A2:D5")!, { look: true, header: false, room: 400 }).cells.filter(({ row }) => row === 0).map(({ width }) => width);
    expect(widths[0]).toBe(sheet.widths(0));
    expect(widths[2]).toBeGreaterThan(sheet.widths(3));
  });
  it("keeps a merged cell that a range cuts in two", () => {
    const table = sheetTable(book.open(0), parseArea("C1:D3")!, { look: true, header: false, room: 400 });
    expect(textAt(table, 0, 0)).toBe("분기별 매출");
    expect(cellOf(table, 0, 0).cols).toBe(2);
  });
  it("refuses files without sheets", () => { expect(() => readBook(zipSync({ "xl/workbook.xml": strToU8("<workbook/>") }))).toThrow(); });
  it("also comes from rows of text", () => {
    const sheet = bookOfRows([["이름", "점수"], ["가", "1,200"]], "a").open(0), table = sheetTable(sheet, usedArea(sheet)!, { look: false, header: true, room: 400 });
    expect(cellOf(table, 1, 1).blocks[0]).toMatchObject({ align: "RIGHT" });
    expect(cellOf(table, 1, 0).blocks[0]).toMatchObject({ align: "LEFT" });
  });
});

describe("the description of a chart", () => {
  const rows = [["분기", "신규", "해지"], ["1분기", "120", "30"], ["2분기", "150", "42"], ["합계", "270", "72"]];
  const recipes: Recipe[] = [
    { form: "column", title: "", turned: false, totals: false, part: null }, { form: "pie", title: "고객 (단위: 명)", turned: true, totals: true, part: { r0: 0, c0: 1, r1: 12, c1: 3 } }, { form: "line", title: "제목: 부제", turned: false, totals: true, part: null },
  ];
  it("tells how to draw it again, in both languages", () => { for (const recipe of recipes) for (const korean of [true, false]) expect(readCaption(caption(chartData(rows, recipe.turned, recipe.totals)!, recipe, korean))).toEqual(recipe); });
  it("reads well", () => { expect(caption(chartData(rows)!, { ...recipes[0], title: "고객" }, true)).toBe("세로 막대 차트 「고객」: 신규: 1분기 120, 2분기 150; 해지: 1분기 30, 2분기 42"); });
  it("is not found in other descriptions", () => { for (const text of ["", "회사 로고", "차트: 가 1"]) expect(readCaption(text)).toBeNull(); });
  it("points to the table that it came from", () => {
    const text = caption(chartData(rows)!, recipes[0], true);
    expect(likeness(text, rows.map((row) => row.map((one) => one.replace("120", "500"))), recipes[0])).toBe(1);
    expect(likeness(text, [["과목", "점수"], ["국어", "90"]], recipes[0])).toBe(0);
  });
});
