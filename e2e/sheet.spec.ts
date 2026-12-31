import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { locked, people } from "../test/locked.ts";
import { workbook } from "../test/workbook.ts";
import { violationsOf } from "./axe.ts";
import { expect, test, type App } from "./app.ts";

const pick = async (app: App, menu: string, item: string, name: string, buffer: Buffer) => {
  const chooser = app.page.waitForEvent("filechooser");
  await app.menu(menu, item);
  await (await chooser).setFiles({ name, buffer, mimeType: "application/octet-stream" });
};
const press = (app: App, name: string) => app.page.locator("dialog").getByRole("button", { name, exact: true }).click();
/** The cells of the first table of the body. */
const cells = (app: App) => app.read((editor) => {
  const { doc } = editor;
  for (let para = 0; para < doc.raw.getParagraphCount(0); para++) for (let ctl = 0; ctl < 4; ctl++) try {
    doc.raw.getTableDimensions(0, para, ctl);
    const table = doc.tableOf({ sec: 0, para, path: [], ctl });
    return [...new Set(doc.cells(table).map(({ cellIdx }) => cellIdx))].map((cell) => { const ctx = doc.cellCtx(table, cell), last = doc.paraCount(ctx) - 1; return doc.textOf({ ctx, a: { p: 0, o: 0 }, b: { p: last, o: doc.paraLength(ctx, last) } }); });
  } catch { /* No table here. */ }
  return [];
});

test("brings in a part of a workbook as a table", async ({ app, page }) => {
  await app.start();
  await pick(app, "넣기", "엑셀, CSV 표", "매출.xlsx", Buffer.from(workbook()));
  const dialog = page.locator("dialog"), range = dialog.getByLabel("범위");
  await expect(range).toHaveValue("A1:D5");
  await expect(dialog.locator(".sheet-preview")).toContainText("1,200");
  await expect(dialog.getByRole("status")).toContainText("4줄 × 3칸");
  await expect(dialog.getByRole("status")).toContainText("숨긴 줄과 칸 2개");
  expect(await violationsOf(page)).toEqual([]);
  await range.fill("없음");
  await press(app, "가져오기");
  await expect(dialog).toBeVisible();
  await range.fill("a2:d5");
  await press(app, "가져오기");
  await expect.poll(() => cells(app)).toEqual(["분기", "금액", "날짜", "1분기\n(잠정)", "1,200", "", "2분기", "1,500", "2026-12-31"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => cells(app)).toEqual([]);
});

test("opens workbooks and CSV files as new documents", async ({ app, page }) => {
  await app.start();
  await app.open("매출.xlsx", Buffer.from(workbook()));
  await page.locator("dialog").getByLabel("시트").selectOption({ label: "숨김 (숨긴 시트)" });
  await press(app, "가져오기");
  await expect.poll(() => cells(app)).toEqual(["1", "TRUE"]);
  await expect(page.getByLabel("문서 이름")).toHaveValue("매출");
  await app.open("명단.csv", Buffer.from("이름,점수\n가,10\n"));
  await press(app, "버리고 계속");
  await press(app, "가져오기");
  await expect.poll(() => cells(app)).toEqual(["이름", "점수", "가", "10"]);
  await app.open("옛것.xls", people("biff8"));
  await press(app, "버리고 계속");
  await page.locator("dialog").getByLabel("시트").selectOption({ label: "명단" });
  await press(app, "가져오기");
  await expect.poll(async () => (await cells(app)).slice(0, 9)).toEqual(["수료자 명단", "", "", "", "", "번호", "이름", "수료일", "점수"]);
});

test("opens a protected workbook, and makes a document of every row", async ({ app, page }) => {
  await app.start();
  await app.open("명단.xlsx", locked(people("xlsx"), "비밀1"));
  await page.locator("dialog").getByLabel("암호").fill("아님");
  await press(app, "열기");
  await expect(page.locator("dialog .error")).toBeVisible();
  await page.locator("dialog").getByLabel("암호").fill("비밀1");
  await press(app, "열기");
  await expect(page.locator("dialog")).toContainText("표로 가져오기");
  await press(app, "취소");
  await page.locator(".ime").focus();
  await app.menu("넣기", "누름틀");
  await page.getByLabel("필드 이름").fill("이름");
  await page.getByRole("button", { name: "넣기", exact: true }).last().click();
  await page.locator('.rail [data-panel="form"]').click();
  await page.getByRole("button", { name: "여러 벌 만들기" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "엑셀, CSV 파일 고르기" }).click();
  await (await chooser).setFiles({ name: "명단.xls", mimeType: "", buffer: people("biff8") });
  await expect(page.locator("dialog").getByRole("status")).toContainText("문서 3개를 만듭니다");
  expect(await violationsOf(page)).toEqual([]);
  const waiting = page.waitForEvent("download");
  await press(app, "만들기");
  const files = unzipSync(readFileSync(await (await waiting).path()));
  expect(Object.keys(files).map((name) => name.replace(/^(\d+) .* - /, "$1 "))).toEqual(["001 1.hwpx", "002 2.hwpx", "003 3.hwpx"]);
  expect(Object.values(files).map((file) => /김하나|이두리|박세찬/.exec(strFromU8(unzipSync(file)["Contents/section0.xml"]))?.[0])).toEqual(["김하나", "이두리", "박세찬"]);
  expect(await app.read((editor) => [editor.working, editor.doc.fields()[0].value])).toEqual([false, ""]);
});

const TABLE = "# 고객\n\n| 분기 | 신규 | 해지 |\n|---|---|---|\n| 1분기 | 120 | 30 |\n| 2분기 | 150 | 42 |\n";
test("draws a chart again after its table changed", async ({ app, page }) => {
  await app.start();
  await pick(app, "넣기", "다른 문서", "표.md", Buffer.from(TABLE));
  await expect.poll(async () => (await cells(app)).length).toBe(9);
  await app.read((editor) => { const { doc } = editor; for (let para = 0; para < 9; para++) try { doc.raw.getTableDimensions(0, para, 0); editor.select({ ctx: doc.cellCtx(doc.tableOf({ sec: 0, para, path: [], ctl: 0 }), 0), p: 0, o: 0 }); return; } catch { /* No table here. */ } });
  await app.menu("표", "표로 차트 만들기");
  await page.getByRole("button", { name: "꺾은선 차트" }).click();
  await page.getByLabel("제목").fill("분기별 고객");
  await press(app, "넣기");
  const chart = () => app.read((editor) => { const all = editor.doc.objects(0).filter(({ type }) => type === "image"); return all.map((one) => String(editor.doc.objectProps(one).description)); });
  await expect.poll(chart).toEqual(["꺾은선 차트 「분기별 고객」: 신규: 1분기 120, 2분기 150; 해지: 1분기 30, 2분기 42"]);
  await app.read((editor) => { const table = editor.doc.objects(0).find(({ type }) => type === "table")!; editor.change("시험", () => editor.setCellText(editor.doc.tableOf(table), 4, "999")); });
  await app.read((editor) => editor.selectObject(editor.doc.objects(0).find(({ type }) => type === "image")!));
  await app.menu("표", "차트 다시 그리기");
  await expect(page.locator("dialog").getByLabel("제목")).toHaveValue("분기별 고객");
  await press(app, "바꾸기");
  await expect.poll(chart).toEqual(["꺾은선 차트 「분기별 고객」: 신규: 1분기 999, 2분기 150; 해지: 1분기 30, 2분기 42"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await chart())[0]).toContain("1분기 120");
});

test("edits and removes a footnote of a table", async ({ app, page }) => {
  await app.start();
  await pick(app, "넣기", "다른 문서", "표.md", Buffer.from("본문[^a]\n\n| 가[^1] | 나[^2] |\n|---|---|\n| 1 | 2 |\n\n[^a]: 본문 각주\n[^1]: 첫 각주\n[^2]: 둘째 각주\n"));
  const notes = () => app.read((editor) => { const { doc } = editor, found: string[] = []; for (let index = 0; index < 5; index++) try { const from = JSON.parse(doc.raw.getPageFootnoteInfo(0, index)); if (from.notePath.length) found.push(doc.cellNote(0, from.paraIdx, from.notePath, from.noteControlIdx)!.text); } catch { /* No more. */ } return found; });
  await expect.poll(notes).toEqual(["첫 각주", "둘째 각주"]);
  // Clicking it at the end of the page opens it.
  const spot = await app.read((editor) => { const { raw } = editor.doc, { width, height } = editor.doc.pages()[0]; for (let y = height - 1; y > height / 2; y -= 3) { const hit = JSON.parse(raw.hitTestInFootnote(0, width / 4, y)); if (hit.hit && hit.footnoteIndex === 2) return { x: 1 / 4, y: y / height }; } return null; });
  const box = (await page.locator(".page").first().boundingBox())!;
  await page.locator(".page").first().click({ position: { x: box.width * spot!.x, y: box.height * spot!.y } });
  const text = page.locator("dialog textarea");
  await expect(text).toHaveValue("둘째 각주");
  await text.fill("고친 각주\n두 줄");
  await press(app, "고치기");
  await expect.poll(notes).toEqual(["첫 각주", "고친 각주\n두 줄"]);
  await app.menu("넣기", "표 안의 각주 고치기");
  await expect(text).toHaveValue("고친 각주\n두 줄");
  await press(app, "이 각주 지우기");
  await expect.poll(notes).toEqual(["첫 각주"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(notes).toEqual(["첫 각주", "고친 각주\n두 줄"]);
});

test("stops while adding a long document, and leaves the open one as it was", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("그대로");
  const long = Buffer.from(Array.from({ length: 4000 }, (_, index) => `- 항목 ${index} **굵게** 글`).join("\n"));
  await pick(app, "넣기", "다른 문서", "긴 글.md", long);
  const card = page.locator(".progress");
  await expect(card).toContainText("넣는 중");
  await page.keyboard.press("x");
  await card.getByRole("button", { name: "취소" }).click();
  await expect(card).toBeHidden();
  expect(await app.read((editor) => [editor.doc.paraCount({ t: "body", sec: 0 }), editor.doc.chars({ t: "body", sec: 0 }, 0).join(""), editor.working])).toEqual([1, "그대로", false]);
  await page.keyboard.type("!");
  await expect.poll(() => app.read((editor) => editor.doc.chars({ t: "body", sec: 0 }, 0).join(""))).toBe("그대로!");
});
