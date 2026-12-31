import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { violationsOf } from "./axe.ts";
import { expect, test, type App } from "./app.ts";

const MARKDOWN = "# 사업 계획\n\n**핵심** 내용과 [안내](https://example.com/a)입니다.\n\n## 일정\n\n- 하나\n  - 안쪽\n- 둘\n\n| 단계 | 기간 |\n|---|---|\n| 준비 | 7월 |\n\n$$\\frac{a}{b}$$\n";
const paste = (app: App, text: string, html = "") => app.page.evaluate(([plain, rich]) => {
  const data = new DataTransfer();
  data.setData("text/plain", plain);
  if (rich) data.setData("text/html", rich);
  const event = new Event("paste", { bubbles: true, cancelable: true });
  // Firefox does not take the data of a clipboard event that a script made.
  Object.defineProperty(event, "clipboardData", { value: data });
  document.activeElement!.dispatchEvent(event);
}, [text, html]);
const outline = (app: App) => app.read((editor) => editor.doc.outline().map(({ level, title }) => `${level} ${title}`));
const tables = (app: App) => app.read((editor) => { const { raw } = editor.doc; const found: string[] = []; for (let p = 0; p < raw.getParagraphCount(0); p++) { for (let ctl = 0; ctl < 4; ctl++) try { const { rowCount, colCount } = JSON.parse(raw.getTableDimensions(0, p, ctl)); found.push(`${rowCount}x${colCount}`); } catch { /* No table here. */ } } return found; });
const pick = async (app: App, menu: string, item: string, file: { name: string; buffer: Buffer }) => {
  const chooser = app.page.waitForEvent("filechooser");
  await app.menu(menu, item);
  await (await chooser).setFiles({ ...file, mimeType: "application/octet-stream" });
};
const press = (app: App, name: string) => app.page.locator("dialog").getByRole("button", { name, exact: true }).click();
const word = () => {
  const p = (text: string, props = "") => `<w:p><w:pPr>${props}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  return Buffer.from(zipSync({ "word/document.xml": strToU8(`<w:document xmlns:w="w"><w:body>${p("워드 제목", '<w:outlineLvl w:val="0"/>')}${p("워드 본문")}<w:tbl><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>${p("왼쪽")}</w:tc><w:tc>${p("오른쪽")}</w:tc></w:tr></w:tbl>${p("끝")}</w:body></w:document>`) }));
};

test("opens Word, Markdown and text files as new documents", async ({ app, page }) => {
  await app.start();
  await app.open("보고서.docx", word());
  await expect(page.locator(".toast").last()).toContainText("워드 문서를 한글 문서로");
  expect(await outline(app)).toEqual(["1 워드 제목"]);
  await expect.poll(() => tables(app)).toEqual(["1x2"]);
  expect(await app.read(({ name, dirty, handle }) => [name, dirty, handle])).toEqual(["보고서", true, null]);
  const saved = await app.save("HWP로 저장");
  expect(saved.name).toBe("보고서.hwp");

  await app.open("계획.md", Buffer.from(MARKDOWN));
  await expect.poll(() => outline(app)).toEqual(["1 사업 계획", "2 일정"]);
  // A text file in the old Korean encoding: "가나".
  await app.open("옛글.txt", Buffer.from([0xb0, 0xa1, 0xb3, 0xaa]));
  await page.getByRole("button", { name: "버리고 계속" }).click();
  await expect.poll(() => app.text()).toContain("가나");
});

test("says why other files of Word cannot be opened", async ({ app, page }) => {
  await app.start();
  const old = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504), Buffer.from("WordDocument", "utf16le")]);
  await app.open("옛 문서.doc", old);
  await expect(page.locator(".toast.error")).toContainText("DOCX로 저장");
});

test("pastes headings and lists of pages", async ({ app }) => {
  await app.start();
  await paste(app, "제목\n하나\n안\n둘", '<h2>제목</h2><ul><li>하나<ul><li>안</li></ul></li><li><a href="https://example.com/b">둘</a></li></ul><p>끝 <b>굵게</b></p>');
  expect(await outline(app)).toEqual(["2 제목"]);
  const heads = () => app.read((editor) => Array.from({ length: editor.doc.paraCount({ t: "body", sec: 0 }) }, (_, p) => editor.doc.paraProps({ t: "body", sec: 0 }, p).headType));
  expect(await heads()).toEqual(["Outline", "Bullet", "Bullet", "Bullet", "None"]);
  await app.menu("편집", "실행 취소");
  expect(await heads()).toHaveLength(1);
});

test("offers formatting for pasted Markdown", async ({ app, page }) => {
  await app.start();
  await paste(app, MARKDOWN);
  expect(await app.text()).toContain("**핵심**");
  await page.getByRole("button", { name: "서식으로 바꾸기" }).click();
  await expect.poll(() => outline(app)).toEqual(["1 사업 계획", "2 일정"]);
  expect(await app.text()).not.toContain("**");
  await expect.poll(() => tables(app)).toEqual(["2x2"]);
  // One step to undo, back to the empty page.
  await app.menu("편집", "실행 취소");
  expect((await app.text()).trim()).toBe("");
});

test("pastes text only", async ({ app, page }) => {
  await app.start();
  await page.keyboard.press("Control+b");
  await page.keyboard.type("abc");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+c");
  await page.keyboard.press("End");
  await page.keyboard.press("Control+b");
  await page.keyboard.type(" ");
  await page.evaluate(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "V", code: "KeyV", ctrlKey: true, shiftKey: true, bubbles: true })); });
  await paste(app, "abc", "<b>abc</b>");
  expect(await app.read((editor) => { const at = (o: number) => !!editor.doc.charProps({ ctx: { t: "body", sec: 0 }, p: 0, o }).bold; return [at(1), at(5)]; })).toEqual([true, false]);
});

test("makes a table of contents and brings it up to date", async ({ app, page }) => {
  await app.start();
  await app.menu("넣기", "마크다운");
  expect(await violationsOf(page)).toEqual([]);
  await page.locator("dialog textarea").fill(MARKDOWN);
  await press(app, "넣기");
  await expect.poll(() => outline(app)).toHaveLength(2);
  await app.menu("넣기", "차례");
  expect(await violationsOf(page)).toEqual([]);
  await press(app, "만들기");
  await expect.poll(() => app.text()).toContain("일정\t2");
  // The caret stands behind the contents, at the first heading.
  await page.keyboard.type("새 ");
  await app.menu("넣기", "차례");
  await press(app, "새로 고치기");
  await expect.poll(() => app.text()).toMatch(/새 사업 계획\t2/);
});

test("puts another document in", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("other text");
  const other = await app.save("HWPX로 저장");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("first");
  await pick(app, "넣기", "다른 문서", { name: other.name, buffer: other.bytes });
  await expect.poll(() => app.text()).toMatch(/first\s+other text/);
  await pick(app, "넣기", "다른 문서", { name: "a.docx", buffer: word() });
  await expect.poll(() => tables(app)).toEqual(["1x2"]);
  await app.menu("편집", "실행 취소");
  await expect.poll(() => tables(app)).toEqual([]);
});

test("turns text into a table, gives it a caption and swaps it", async ({ app, page }) => {
  await app.start();
  await app.read((editor) => editor.type("a\tb\tc\n1\t2\t3"));
  await app.menu("편집", "모두 고르기");
  await app.menu("표", "글을 표로 바꾸기");
  await expect(page.locator("dialog")).toContainText("2줄 × 3칸");
  expect(await violationsOf(page)).toEqual([]);
  await press(app, "바꾸기");
  await expect.poll(() => tables(app)).toEqual(["2x3"]);
  await app.read((editor) => {
    const { raw } = editor.doc;
    for (let para = 0; para < raw.getParagraphCount(0); para++) for (let ctl = 0; ctl < 4; ctl++) {
      try { raw.getTableDimensions(0, para, ctl); } catch { continue; }
      editor.select({ ctx: { t: "cell", sec: 0, para, path: [{ controlIndex: ctl, cellIndex: 0, cellParaIndex: 0 }] }, p: 0, o: 0 });
    }
  });
  await app.menu("표", "줄과 칸 바꾸기");
  await expect.poll(() => tables(app)).toEqual(["3x2"]);
  for (const text of ["매출", "분기별 매출"]) {
    await app.menu("표", "캡션");
    expect(await violationsOf(page)).toEqual([]);
    await page.locator("dialog input[type=text]").fill(text);
    await press(app, "확인");
  }
  const xml = strFromU8(unzipSync((await app.save("HWPX로 저장")).bytes)["Contents/section0.xml"]);
  const caption = /<hp:caption[^]*?<\/hp:caption>/.exec(xml)![0];
  expect(caption).toContain("hp:autoNum");
  expect(caption.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()).toBe("표 분기별 매출");
});

test("saves pages as pictures", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("one");
  await app.menu("쪽", "쪽 나누기");
  await page.keyboard.type("two");
  const save = async () => { const waiting = page.waitForEvent("download"); await press(app, "저장"); const download = await waiting; const { readFile } = await import("node:fs/promises"); return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) }; };
  await app.menu("파일", "그림\\(PNG\\)으로 저장");
  expect(await violationsOf(page)).toEqual([]);
  const one = await save();
  expect([/-\d\.png$/.test(one.name), one.bytes.subarray(1, 4).toString()]).toEqual([true, "PNG"]);
  await app.menu("파일", "그림\\(PNG\\)으로 저장");
  await page.locator("dialog").getByText("모든 쪽").click();
  expect(Object.keys(unzipSync((await save()).bytes))).toHaveLength(2);
});

test("draws a chart from a table", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("분기\t신규\t해지");
  for (const line of ["1분기\t120\t30", "2분기\t150\t42", "합계\t270\t72"]) { await page.keyboard.press("Enter"); await page.keyboard.type(line); }
  await app.menu("편집", "모두 고르기");
  await app.menu("표", "글을 표로 바꾸기");
  await press(app, "바꾸기");
  await expect.poll(() => tables(app)).toEqual(["4x3"]);
  await app.read((editor) => {
    const { raw } = editor.doc;
    for (let para = 0; para < raw.getParagraphCount(0); para++) for (let ctl = 0; ctl < 4; ctl++) {
      try { raw.getTableDimensions(0, para, ctl); } catch { continue; }
      editor.select({ ctx: { t: "cell", sec: 0, para, path: [{ controlIndex: ctl, cellIndex: 0, cellParaIndex: 0 }] }, p: 0, o: 0 });
    }
  });
  await app.menu("표", "표로 차트 만들기");
  await expect(page.locator("canvas.chart-preview")).toHaveAttribute("aria-label", /신규: 1분기 120, 2분기 150; 해지: 1분기 30, 2분기 42/);
  expect(await violationsOf(page)).toEqual([]);
  await page.getByRole("button", { name: "원 차트" }).click();
  await expect(page.locator("canvas.chart-preview")).toBeHidden();
  await page.getByRole("button", { name: "꺾은선 차트" }).click();
  await press(app, "넣기");
  const pictures = () => app.read((editor) => editor.doc.objects(0).filter(({ type }) => type === "image").length);
  await expect.poll(pictures).toBe(1);
  await app.menu("편집", "실행 취소");
  await expect.poll(pictures).toBe(0);
});

test("checks an official document", async ({ app, page }) => {
  await app.start();
  for (const line of ["1. 일시: 2026년 1월 6일 오후 3시", "3. 장소", "붙임  계획 1부."]) { await page.keyboard.type(line); await page.keyboard.press("Enter"); }
  await app.menu("도구", "공문서 점검");
  await expect(page.locator(".official-row")).toHaveCount(4);
  expect(await violationsOf(page)).toEqual([]);
  await press(app, "고치기");
  await expect.poll(() => app.text()).toMatch(/1\. 일시: 2026\. 1\. 6\. 15:00\s+2\. 장소\s+붙임 {2}계획 1부\. {2}끝\./);
  await app.menu("도구", "공문서 점검");
  await expect(page.getByText("고칠 곳을 찾지 못했습니다.")).toBeVisible();
  await page.keyboard.press("Escape");
  // Dates and times in tables count as well.
  await app.read((editor) => { const { doc } = editor; editor.change("표", () => { doc.raw.createTable(0, 0, 0, 2, 2); }); let para = 0; while (para < 5) try { doc.raw.getTableDimensions(0, para, 0); break; } catch { para++; } editor.select({ ctx: doc.cellCtx(doc.tableOf({ sec: 0, para, path: [], ctl: 0 }), 3), p: 0, o: 0 }); });
  await page.locator(".ime").focus();
  await page.keyboard.type("2026-01-06 오전 9시");
  await app.menu("도구", "공문서 점검");
  await expect(page.locator(".official-row")).toHaveCount(2);
  await press(app, "고치기");
  await expect.poll(() => app.text()).toContain("2026. 1. 6. 09:00");
});

test("shows how far a conversion is, and can stop it", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("그대로");
  const chooser = page.waitForEvent("filechooser");
  await app.menu("파일", "열기");
  await page.getByRole("button", { name: "버리고 계속" }).click({ timeout: 3000 }).catch(() => {});
  await (await chooser).setFiles({ name: "긴 글.txt", mimeType: "text/plain", buffer: Buffer.from("한 줄입니다\n".repeat(60_000)) });
  const discard = page.getByRole("button", { name: "버리고 계속" });
  if (await discard.isVisible().catch(() => false)) await discard.click();
  await expect(page.locator(".progress p")).toContainText("문서를 바꾸는 중", { timeout: 20_000 });
  await page.locator(".progress").getByRole("button", { name: "취소" }).click();
  await expect(page.locator(".progress")).toBeHidden();
  expect(await app.text()).toContain("그대로");
});
