import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "./app.ts";

test("types, formats, copies and undoes", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("첫 문단입니다");
  await page.keyboard.press("Enter");
  await page.keyboard.type("둘째 hello");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await page.keyboard.press("Control+b");
  expect(await app.read((editor) => [editor.doc.textOf(editor.range), editor.charProps.bold])).toEqual(["hello", true]);
  await expect(page.getByRole("button", { name: "진하게", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("textbox", { name: "글자 크기" }).fill("18");
  await page.keyboard.press("Enter");
  expect(await app.read((editor) => editor.charProps.fontSize)).toBe(1800);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  expect(await app.read((editor) => [editor.charProps.bold, editor.charProps.fontSize])).toEqual([false, 1000]);
  await page.keyboard.press("Control+Shift+z");
  expect(await app.read((editor) => editor.charProps.bold)).toBe(true);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  expect((await app.text()).trim()).toBe("");
  await page.keyboard.press("Control+z");
  expect(await app.text()).toContain("첫 문단입니다");
});

test("copies and pastes with formatting", async ({ app, page, browserName }) => {
  test.skip(browserName !== "chromium", "Headless Firefox and WebKit do not share the clipboard");
  await app.start();
  await page.keyboard.type("복사할 글");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Control+c");
  await page.keyboard.press("End");
  await page.keyboard.press("Control+v");
  expect((await app.text()).trim()).toBe("복사할 글복사할 글");
  expect(await app.read((editor) => editor.charProps.bold)).toBe(true);
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("Control+x");
  expect((await app.text()).trim()).toBe("");
});

test("composes Korean", async ({ app, page, browserName }) => {
  test.skip(browserName !== "chromium", "Uses the DevTools protocol");
  await app.start();
  const input = await page.context().newCDPSession(page);
  for (const word of ["한글", "문서"]) {
    for (const text of word === "한글" ? ["ㅎ", "하", "한"] : ["ㅁ", "무", "문"]) await input.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await input.send("Input.insertText", { text: word });
  }
  await page.keyboard.type(" ok");
  expect((await app.text()).trim()).toBe("한글문서 ok");
  await page.keyboard.press("Control+z");
  expect((await app.text()).trim()).not.toContain("ok");
});

test("selects with the mouse", async ({ app, page }) => {
  await app.start("보고서");
  const at = await app.at((await app.read((editor) => editor.doc.caretRect({ ctx: { t: "body", sec: 0 }, p: 0, o: 8 })))!);
  await page.mouse.dblclick(at.x, at.y + 8);
  expect(await app.read((editor) => editor.doc.textOf(editor.range))).toBe("1분기");
  await page.waitForTimeout(600);
  await page.mouse.click(at.x, at.y + 8, { clickCount: 3 });
  expect(await app.read((editor) => editor.doc.textOf(editor.range))).toContain("업무 추진 보고");
  await page.mouse.click(at.x, at.y + 8, { button: "right" });
  await expect(page.locator(".popover .menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".popover")).toBeHidden();
});

test("edits tables", async ({ app, page }) => {
  await app.start();
  await page.getByRole("button", { name: "표 넣기" }).click();
  await page.getByRole("button", { name: "3줄 3칸" }).click();
  await page.keyboard.type("가");
  await page.keyboard.press("Tab");
  await page.keyboard.type("나");
  const size = () => app.read((editor) => { const { rowCount, colCount } = editor.doc.dimensions(editor.table!); return [rowCount, colCount]; });
  await app.menu("표", "아래에 줄 추가");
  await app.menu("표", "오른쪽에 칸 추가");
  expect(await size()).toEqual([4, 4]);
  await app.menu("표", "칸 지우기");
  await app.menu("표", "줄 지우기");
  expect(await size()).toEqual([3, 3]);
  const [from, to] = await app.read((editor) => { const cells = editor.doc.cells(editor.table!); return [cells[3], cells[7]].map((cell) => ({ x: cell.x + cell.w / 2, y: cell.y + cell.h / 2 })); });
  const [a, b] = [await app.at(from), await app.at(to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, b.y, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  await app.menu("표", "셀 합치기");
  expect(await app.read((editor) => editor.doc.cells(editor.table!).length)).toBe(6);
  await app.menu("표", "표 지우기");
  expect(await app.read((editor) => [editor.ctx.t, editor.doc.objects(0).length])).toEqual(["body", 0]);
  await page.keyboard.type("끝");
  expect((await app.text()).trim()).toBe("끝");
});

test("calculates in a table", async ({ app, page }) => {
  await app.start();
  await app.menu("넣기", "표");
  await page.keyboard.type("12");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("30");
  await page.keyboard.press("ArrowDown");
  await app.menu("표", "계산식");
  await page.getByRole("button", { name: "계산", exact: true }).click();
  expect(await app.read((editor) => editor.doc.chars(editor.ctx, 0).join(""))).toBe("42");
});

test("inserts and changes objects", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("본문");
  const chooser = page.waitForEvent("filechooser");
  await app.menu("넣기", "그림");
  await (await chooser).setFiles("public/icon-192.png");
  await expect.poll(() => app.read((editor) => editor.doc.objects(0).map(({ type }) => type))).toEqual(["image"]);
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await app.menu("넣기", "둥근 사각형");
  await expect(page.getByRole("tab", { name: "개체" })).toBeVisible();
  const before = await app.read((editor) => ({ x: editor.object!.x + editor.object!.w / 2, y: editor.object!.y + editor.object!.h / 2, w: editor.object!.w }));
  const at = await app.at(before);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y + 60, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  // The new place is read when the page is drawn again, which can take a while.
  await expect.poll(async () => { const now = await app.read((editor) => ({ x: editor.object!.x + editor.object!.w / 2, y: editor.object!.y + editor.object!.h / 2 })); return Math.hypot(now.x - before.x - 40, now.y - before.y - 60); }).toBeLessThan(5);
  const handle = (await page.locator(".handle.e").boundingBox())!;
  await page.mouse.move(handle.x + 5, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle.x + 55, handle.y + 5, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  await expect.poll(async () => Math.abs(await app.read((editor) => editor.object!.w) - before.w - 50)).toBeLessThan(5);
  await page.keyboard.press("Delete");
  expect(await app.read((editor) => editor.doc.objects(0).length)).toBe(1);
});

test("writes in text boxes, notes and headers", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("본문");
  await app.menu("넣기", "각주");
  await page.keyboard.type("각주 내용");
  expect(await app.read((editor) => [editor.ctx.t, editor.doc.chars(editor.ctx, 0).join("").includes("각주 내용")])).toEqual(["note", true]);
  await page.keyboard.press("Escape");
  expect(await app.read((editor) => editor.ctx.t)).toBe("body");
  await app.menu("쪽", "머리말");
  await page.keyboard.type("머리말 내용");
  await expect(page.locator(".band")).toBeVisible();
  await page.keyboard.press("Escape");
  await app.menu("넣기", "글상자");
  await page.keyboard.type("상자 안");
  expect(await app.read((editor) => [editor.ctx.t, editor.doc.chars(editor.ctx, 0).join("")])).toEqual(["cell", "상자 안"]);
});

test("adds links, equations, symbols, notes and bookmarks", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("홈페이지 안내");
  await page.keyboard.press("Home");
  await page.keyboard.press("Control+Shift+ArrowRight");
  await page.keyboard.press("Control+k");
  await page.getByLabel("주소").fill("jiwon.io");
  await page.getByRole("button", { name: "넣기", exact: true }).last().click();
  await expect.poll(() => app.read((editor) => editor.doc.raw.getHyperlinkContext(JSON.stringify({ section: 0, para: 0, cellPath: [] })))).toContain("https://jiwon.io");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await app.menu("넣기", "메모");
  await page.getByLabel("내용").fill("확인해 주세요");
  await page.getByRole("button", { name: "달기" }).click();
  await expect(page.locator(".memo")).toContainText("확인해 주세요");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await app.menu("넣기", "수식");
  await page.locator("dialog textarea").fill("a over b");
  await expect(page.locator(".equation-preview img")).toBeVisible();
  await page.getByRole("button", { name: "넣기", exact: true }).last().click();
  await expect.poll(() => app.read((editor) => editor.doc.objects(0).map(({ type }) => type))).toContain("equation");
  await page.getByRole("button", { name: "문자표" }).click();
  await page.locator(".symbols button", { hasText: "※" }).click();
  await page.keyboard.press("Escape");
  await app.menu("넣기", "책갈피");
  await page.locator("dialog").getByLabel("이름").fill("여기");
  await page.getByRole("button", { name: "넣기", exact: true }).last().click();
  await page.locator('.rail [data-panel="bookmarks"]').click();
  await expect(page.locator(".item")).toContainText("여기");
});

test("finds and replaces", async ({ app, page }) => {
  await app.start("보고서");
  await page.keyboard.press("Control+f");
  await page.getByRole("searchbox", { name: "찾을 말" }).fill("추진");
  await expect(page.locator(".panel")).toContainText("3곳");
  await expect(page.locator(".mark").first()).toBeVisible();
  await page.getByLabel("바꿀 말").fill("진행");
  await page.getByRole("button", { name: "바꾸기", exact: true }).click();
  await expect(page.locator(".panel")).toContainText("2곳");
  expect(await app.read((editor) => editor.doc.charProps({ ctx: { t: "body", sec: 0 }, p: 0, o: 15 }).bold)).toBe(true);
  await page.getByRole("button", { name: "모두 바꾸기" }).click();
  expect(await app.text()).not.toContain("추진");
});

test("sets up pages", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("하나");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.type("둘");
  expect(await app.read((editor) => editor.doc.pageCount)).toBe(2);
  await expect(page.locator(".status")).toContainText("2 / 2쪽");
  await page.keyboard.press("F7");
  await page.getByRole("button", { name: "가로", exact: true }).click();
  expect(await app.read((editor) => { const [{ width, height }] = editor.doc.pages(); return width > height; })).toBe(true);
  await page.locator("label", { hasText: "위치" }).locator("select").selectOption({ label: "아래 가운데" });
  await page.locator("label", { hasText: "개수" }).locator("input").fill("2");
  await page.keyboard.press("Enter");
  await expect.poll(() => app.read((editor) => JSON.parse(editor.doc.raw.getColumnDef(0)).columnCount)).toBe(2);
});

test("makes real arrows and round corners", async ({ app }) => {
  await app.start();
  for (const shape of ["화살표", "둥근 사각형", "선"]) await app.menu("넣기", shape);
  const xml = strFromU8(unzipSync((await app.save("HWPX로 저장")).bytes)["Contents/section0.xml"]);
  expect(xml.match(/<hp:line .*?<\/hp:line>/g)?.map((line) => /tailStyle="(\w+)"/.exec(line)?.[1]).sort()).toEqual(["ARROW", "NORMAL"]);
  expect(xml.match(/<hp:rect [^>]*ratio="(\d+)"/)?.[1]).toBe("20");
});

test("numbers lists apart from headings", async ({ app, page }) => {
  await app.start();
  const labels = () => app.read((editor) => Array.from({ length: editor.doc.paraCount({ t: "body", sec: 0 }) }, (_, p) => { const { headType, numberingId } = editor.doc.paraProps({ t: "body", sec: 0 }, p); return `${headType} ${numberingId}`; }));
  await app.menu("서식", "문단 번호");
  await page.keyboard.type("하나");
  await page.keyboard.press("Enter");
  await page.keyboard.type("둘");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("제목");
  await page.evaluate(() => { const { editor } = (window as never as { hanpen: { editor: import("../src/editor/editor.ts").Editor } }).hanpen; editor.applyStyle(editor.doc.styles().find(({ name }) => name === "개요 1")!.id); });
  expect(await labels()).toEqual(["Number 2", "Number 2", "Outline 0"]);
  await page.locator('.rail [data-panel="outline"]').click();
  await expect(page.locator(".panel .item b")).toHaveText("1.");
});
