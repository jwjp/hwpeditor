import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { initSync } from "@rhwp/core";
import { buildDocument } from "../src/convert/build.ts";
import { fromMarkdown } from "../src/convert/from-markdown.ts";
import { findContents, writeContents } from "../src/engine/contents.ts";
import { Doc } from "../src/engine/doc.ts";

beforeAll(() => {
  Object.assign(globalThis, { measureTextWidth: (font: string, text: string) => text.length * (parseFloat(/([\d.]+)px/.exec(font)?.[1] ?? "10") * 0.8) });
  initSync({ module: readFileSync("node_modules/@rhwp/core/rhwp_bg.wasm") });
});
const body = { t: "body", sec: 0 } as const;
const lines = (doc: Doc) => { const found = findContents(doc)!; return Array.from({ length: found.to - found.from + 1 }, (_, index) => doc.raw.getTextRange(0, found.from + index, 0, 200)); };
const filler = Array.from({ length: 60 }, (_, index) => `문단 ${index}`).join("\n\n");

it("lists the headings with the pages where they end up, and does so again", () => {
  const doc = new Doc(buildDocument(fromMarkdown(`# 하나\n\n${filler}\n\n## 둘\n\n글\n\n### 셋\n\n#### 넷`)).raw);
  const options = { title: "차례", levels: 3, newPage: true };
  const end = writeContents(doc, { ctx: body, p: 0, o: 0 }, options)!;
  expect(lines(doc)[0]).toBe("차례");
  const pages = new Map(doc.outline().map(({ title, page }) => [title, page]));
  expect(pages.get("하나")).toBe(2);
  expect(pages.get("둘")).toBeGreaterThan(2);
  expect(lines(doc).slice(1)).toEqual(["하나", "둘", "셋"].map((title) => `${title}\t${pages.get(title)}`));
  expect(doc.raw.getTextRange(0, end.p, 0, 10)).toBe("하나");

  const count = doc.paraCount(body);
  const heading = doc.outline().find(({ title }) => title === "둘")!;
  doc.insert({ ctx: body, p: heading.paragraph, o: 0 }, "새 ");
  writeContents(doc, { ctx: body, p: 5, o: 0 }, options);
  expect(lines(doc)[2]).toMatch(/^새 둘\t\d+$/);
  expect(doc.paraCount(body)).toBe(count);
  expect(doc.outline().map(({ title }) => title)).toEqual(["하나", "새 둘", "셋", "넷"]);
});
it("needs headings", () => {
  const doc = new Doc(buildDocument(fromMarkdown("글")).raw);
  expect(writeContents(doc, { ctx: body, p: 0, o: 0 }, { title: "차례", levels: 3, newPage: false })).toBeNull();
});
