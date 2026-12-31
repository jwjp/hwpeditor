import { describe, expect, it } from "vitest";
import { openBook, recordsOf } from "../src/convert/book.ts";
import { sheetTable, usedArea } from "../src/convert/from-xlsx.ts";
import { parseRows, writeRows } from "../src/io/merge.ts";
import { lockOf, open } from "../src/io/unlock/index.ts";
import { locked, people } from "./locked.ts";

describe("older workbooks", () => {
  for (const type of ["biff8", "xlsb"] as const) it(`reads ${type}`, async () => {
    const book = await openBook(people(type), "xls", "명단");
    expect([book.names, book.hidden, book.plain]).toEqual([["안내", "명단"], [false, false], true]);
    const sheet = book.open(1), area = usedArea(sheet)!;
    expect(area).toEqual({ r0: 0, c0: 0, r1: 5, c1: 3 });
    const table = sheetTable(sheet, area, { look: false, header: true, room: 400 });
    expect(table.cells[0]).toMatchObject({ cols: 4 });
    expect([...sheet.rows.get(3)!.values()].map(({ text }) => text)).toEqual(["1", "김하나", "2026-12-31", "95%"]);
  });
  it("finds the rows for the fields of a form", async () => {
    const book = await openBook(people("xlsx"), "xlsx", "명단");
    expect(recordsOf(book, ["이름", "수료일"])).toEqual([["번호", "이름", "수료일", "점수"], ["1", "김하나", "2026-12-31", "95%"], ["2", "이두리", "2027-01-01", "80%"], ["3", "박세찬", "2027-01-02", "70%"]]);
    expect(recordsOf(book, ["주소"])).toBeNull();
  });
  it("writes rows that can be read back", () => {
    const rows = [["이름", "글"], ["가,나", '큰 "따옴표"'], ["다", "두\n줄\t탭"]];
    expect([parseRows(writeRows(rows, "\t")), parseRows(writeRows(rows, ","))]).toEqual([rows, rows]);
  });
});
describe("protected files", () => {
  it("opens them with the password only", () => {
    const plain = people("xlsx"), file = new Uint8Array(locked(plain, "비밀1"));
    expect([lockOf(file), lockOf(new Uint8Array(people("biff8"))), lockOf(new Uint8Array(plain))]).toEqual(["office", null, null]);
    expect(open(file, "office", "아님")).toBe("wrong");
    expect(Buffer.compare(Buffer.from(open(file, "office", "비밀1") as Uint8Array), plain)).toBe(0);
  });
});
