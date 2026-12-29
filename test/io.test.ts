import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, test } from "vitest";
import { cleanHwpx, cleanLines } from "../src/io/hwpx.ts";
import { parseRows, safeName } from "../src/io/merge.ts";

const page = '<hp:pagePr landscape="WIDELY" width="59528" height="84186">';
const lines = (...at: number[]) => `<hp:linesegarray>${at.map((y) => `<hp:lineseg textpos="0" vertpos="${y}" vertsize="1000"/>`).join("")}</hp:linesegarray>`;

describe("line positions", () => {
  test("stay when they fit on the page", () => {
    const xml = `${page}<hp:p>${lines(0, 1600, 70000)}</hp:p>`;
    expect(cleanLines(xml)).toBe(xml);
  });
  test("are left out where they run past the page", () => {
    expect(cleanLines(`${page}<hp:p>${lines(0)}</hp:p><hp:p>${lines(90000)}</hp:p>`)).toBe(`${page}<hp:p>${lines(0)}</hp:p><hp:p></hp:p>`);
  });
  test("leave the rest of the file as it was", () => {
    const zip = zipSync({ mimetype: [strToU8("application/hwp+zip"), { level: 0 }], "Contents/section0.xml": strToU8(page + lines(90000)), "BinData/a.png": strToU8("x") });
    const files = unzipSync(cleanHwpx(zip));
    expect(Object.keys(files)[0]).toBe("mimetype");
    expect(Object.keys(files)).toHaveLength(3);
    const same = zipSync({ mimetype: strToU8("application/hwp+zip"), "Contents/section0.xml": strToU8(page) });
    expect(cleanHwpx(same)).toBe(same);
  });
});

describe("rows for many documents", () => {
  test("come from spreadsheets and CSV", () => {
    expect(parseRows("이름\t부서\r\n홍길동\t기획\n")).toEqual([["이름", "부서"], ["홍길동", "기획"]]);
    expect(parseRows('name,note\n"Kim, A","say ""hi""\nthere"')).toEqual([["name", "note"], ["Kim, A", 'say "hi"\nthere']]);
  });
  test("give safe file names", () => {
    expect(safeName("../a/b:c*?\u0001")).toBe("a b c");
  });
});
