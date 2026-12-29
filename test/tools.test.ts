import { describe, expect, it } from "vitest";
import { compareLines } from "../src/io/diff.ts";
import { cover, findPersonal } from "../src/io/privacy.ts";
import { isCompound, ruleFor } from "../src/spell/rules.ts";
import { wordsOf } from "../src/spell/spell.ts";

describe("personal data", () => {
  const kinds = (text: string) => findPersonal(text).map(({ kind, text: piece }) => [kind, piece]);
  it("finds it", () => {
    expect(kinds("주민번호 900101-1234567, 전화 010-1234-5678 또는 02)123-4567")).toEqual([["resident", "900101-1234567"], ["phone", "010-1234-5678"], ["phone", "02)123-4567"]]);
    expect(kinds("메일 hong.gildong@example.co.kr, 여권 M12345678, 면허 11-12-345678-90")).toEqual([["license", "11-12-345678-90"], ["email", "hong.gildong@example.co.kr"], ["passport", "M12345678"]]);
    expect(kinds("카드 4111-1111-1111-1111, 국민은행 123456-01-234567, 등록번호 123-45-67890")).toEqual([["card", "4111-1111-1111-1111"], ["business", "123-45-67890"], ["account", "123456-01-234567"]]);
  });
  it("leaves other numbers alone", () => expect(kinds("2026-12-29, 1234-5678-9012-3456, 991301-1234567, 문서번호 123456-01-234567, 1,234,567원, 제2026-0012-3456호")).toEqual([]));
  it("counts repeats", () => expect(findPersonal("010-1234-5678 010-1234-5678")[0].count).toBe(2));
  it("covers it without changing its length", () => {
    const covered = (text: string, all = false) => cover(findPersonal(text)[0], all);
    expect([covered("900101-1234567"), covered("010-1234-5678"), covered("hong@example.com"), covered("4111-1111-1111-1111")]).toEqual(["900101-1******", "010-****-5678", "ho**@example.com", "4111-****-****-1111"]);
    expect(covered("900101-1234567", true)).toBe("******-*******");
  });
});

describe("comparing", () => {
  const short = (old: string[], now: string[]) => compareLines(old, now).map(({ type, old: before, new: after }) => `${type}:${before.map(([kind, text]) => (kind === "same" ? text : `[${text}]`)).join("")}>${after.map(([kind, text]) => (kind === "same" ? text : `[${text}]`)).join("")}`);
  it("pairs changed lines and marks words", () => expect(short(["제목", "계약 기간은 1년으로 한다.", "끝"], ["제목", "계약 기간은 2년으로 한다.", "끝"])).toEqual(["same:제목>제목", "changed:계약 기간은 [1년으로] 한다.>계약 기간은 [2년으로] 한다.", "same:끝>끝"]));
  it("tells added from removed", () => expect(short(["가", "나", "다"], ["가", "라 새로운 문단", "다", "마"])).toEqual(["same:가>가", "gone:[나]>", "new:>[라 새로운 문단]", "same:다>다", "new:>[마]"]));
  it("keeps every line", () => {
    let seed = 7;
    const random = (size: number) => (seed = (seed * 48271) % 2147483647) % size;
    for (let round = 0; round < 300; round++) {
      const make = () => Array.from({ length: random(12) }, () => "가나다라"[random(4)].repeat(1 + random(2)));
      const [old, now] = [make(), make()];
      const rows = compareLines(old, now);
      const side = (key: "old" | "new") => rows.filter((row) => row[key].length).map((row) => row[key].map(([, text]) => text).join(""));
      expect([side("old"), side("new")]).toEqual([old, now]);
      expect(rows.every((row) => row.type !== "same" || row.old[0][1] === row.new[0][1])).toBe(true);
    }
  });
  it("copes with long texts that differ everywhere", () => {
    const rows = compareLines(Array.from({ length: 3000 }, (_, at) => `가 ${at}`), Array.from({ length: 3000 }, (_, at) => `나 ${at * 7}`));
    expect(rows.filter(({ old }) => old.length)).toHaveLength(3000);
  });
});

describe("spelling", () => {
  it("knows common mistakes", () => expect(["됬습니다", "몇일", "할께요", "깨끗히", "최대값", "않됩니다", "일일히", "곰곰히"].map(ruleFor)).toEqual(["됐습니다", "며칠", "할게요", "깨끗이", "최댓값", "안 됩니다", "일일이", "곰곰이"]));
  it("leaves right words alone", () => expect(["됐습니다", "않습니다", "안내", "함께", "결제", "솔직히", "안전", "던지다", "멀리", "특히", "영희", "문안"].map(ruleFor)).toEqual(Array(12).fill(null)));
  it("takes words apart", () => {
    const knows = (word: string) => ["안전", "관리", "체계", "안전을"].includes(word);
    expect(["안전관리체계를", "안전관리자", "신안전", "안전괸리", "관리안전괸"].map((word) => isCompound(word, knows))).toEqual([true, true, true, false, false]);
  });
  it("picks whole Hangul words", () => expect(wordsOf("API를 쓰는 3월의 한글(韓글) 문서, 그 끝")).toEqual(["쓰는", "한글", "문서"]));
});
