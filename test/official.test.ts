import { describe, expect, it } from "vitest";
import { chartData, misfit, numberOf, ticks } from "../src/io/chart.ts";
import { checkCell, checkOfficial } from "../src/io/official.ts";

const fixes = (...lines: string[]) => checkOfficial([...lines, "부탁드립니다.  끝."]).map(({ rule, p, old, fix }) => [rule, p, old, fix]);
describe("official documents", () => {
  it("accepts what is right", () => {
    expect(fixes("1. 관련: 총무과-12(2026. 1. 6.)", "2. 다음과 같이 알립니다.", "  가. 일시: 2026. 1. 6.(화) 14:00", "  나. 장소", "    1) 본관", "      가) 회의실", "    2) 별관", "3. 문의")).toEqual([]);
  });
  it("corrects dates and times", () => {
    expect(fixes("2026년 1월 6일까지", "2026.01.06.부터 2026-1-7", "오후 3시 20분, 오전 12:05, 9시 5분", "오후 2시")).toEqual([
      ["date", 0, "2026년 1월 6일", "2026. 1. 6."], ["date", 1, "2026.01.06.", "2026. 1. 6."], ["date", 1, "2026-1-7", "2026. 1. 7."],
      ["time", 2, "오후 3시 20분", "15:20"], ["time", 2, "오전 12:05", "00:05"], ["time", 2, "9시 5분", "09:05"], ["time", 3, "오후 2시", "14:00"],
    ]);
  });
  it("leaves alone what only looks alike", () => {
    expect(fixes("제2026-1-6호", "오후 3시간 동안", "오후 2시 반", "버전 1.2.3", "2026.13.40", "전화 02-2026-1234", "1.5배")).toEqual([]);
  });
  it("puts items in order", () => {
    expect(fixes("1. 하나", "3. 둘", "4. 셋").map(([, , old, fix]) => [old, fix])).toEqual([["3.", "2."], ["4.", "3."]]);
    expect(fixes("1. 하나", "1) 안", "2) 안", "가) 속", "2. 둘").map(([, , old, fix]) => [old, fix])).toEqual([["1)", "가."], ["2)", "나."], ["가)", "1)"]]);
    expect(fixes("1. 하나", "2. 둘", "새 목록", "1. 하나")).toEqual([]);
  });
  it("looks for the end mark", () => {
    const end = (...lines: string[]) => checkOfficial(lines).map(({ rule, p, from, to, fix }) => [rule, p, from, to, fix]);
    expect(end("알립니다. 끝.")).toEqual([["end", 0, 5, 8, "  끝."]]);
    expect(end("알립니다.  끝")).toEqual([["end", 0, 5, 8, "  끝."]]);
    expect(end("알립니다.", "붙임  1. 계획 1부.", "      2. 명단 1부.", "", "총무과장")).toEqual([["end", 2, 15, 15, "  끝."]]);
    expect(end("알립니다.")).toEqual([["end", 0, 0, 5, undefined]]);
  });
});

describe("attachments and cells", () => {
  const found = (...lines: string[]) => fixes(...lines).filter(([rule]) => rule === "attach");
  it("wants two spaces and an amount", () => {
    expect(found("붙임  계획서 1부.")).toEqual([]);
    expect(found("붙임  1. 계획서 1부.", "      2. 명단 2부.")).toEqual([]);
    expect(found("붙임: 계획서 1부.")).toEqual([["attach", 0, ": ", "  "]]);
    expect(found("붙임 1. 계획서 1부.", "     2. 참석자 명단")).toEqual([["attach", 0, " ", "  "], ["attach", 1, "2. 참석자 명단", undefined]]);
    expect(found("붙임 문서를 참고하여 주시기 바랍니다.", "붙임\t계획서 1부.", "붙임과 같이")).toEqual([]);
  });
  it("checks only dates and times in a cell", () => {
    expect(checkCell(["3. 셋째", "2026-01-06 오후 2시"]).map(({ rule, fix }) => [rule, fix])).toEqual([["date", "2026. 1. 6."], ["time", "14:00"]]);
  });
});

describe("charts", () => {
  it("reads numbers as reports write them", () => {
    expect(["1,234", "12.5%", "△3", "(1,000)", "₩500", "30명", "-", "가", "1,23"].map((text) => numberOf(text)?.value ?? null)).toEqual([1234, 12.5, -3, -1000, 500, 30, null, null, null]);
  });
  it("takes a table apart", () => {
    const rows = [["분기", "2025", "2026"], ["1분기", "10명", "12명"], ["2분기", "", "15명"], ["합계", "10명", "27명"]];
    expect(chartData(rows)).toEqual({ labels: ["1분기", "2분기"], unit: "명", series: [{ name: "2025", values: [10, null] }, { name: "2026", values: [12, 15] }] });
    expect(chartData(rows, true)).toMatchObject({ labels: ["2025", "2026"], series: [{ name: "1분기" }, { name: "2분기" }] });
    expect(chartData([["가", "나"], ["다", "라"]])).toBeNull();
    expect(chartData([["가", "3"], ["나", "4"]])).toMatchObject({ labels: ["가", "나"], series: [{ values: [3, 4] }] });
    expect(misfit(chartData(rows)!, "pie")).toBe("parts");
  });
  it("chooses round steps", () => {
    expect(ticks(0, 87)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(ticks(-3, 9)).toEqual([-5, -2.5, 0, 2.5, 5, 7.5, 10]);
    expect(ticks(0, 0)).toContain(0);
  });
});
