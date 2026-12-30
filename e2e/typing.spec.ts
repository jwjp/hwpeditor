import { expect, test } from "./app.ts";

/** Three shapes held by an empty line, like in documents where they float over the text. */
async function withShapes(app: import("./app.ts").App) {
  await app.start();
  await app.page.keyboard.type("앞 문단");
  await app.page.keyboard.press("Enter");
  for (const shape of ["타원", "화살표", "글상자"]) {
    await app.menu("넣기", shape);
    await app.page.keyboard.press("Escape");
    await app.read((editor) => editor.moveToEdge(true));
  }
  await app.page.locator(".ime").focus();
}
const lines = (app: import("./app.ts").App) => app.read((editor) => { const ctx = { t: "body", sec: 0 } as const; return Array.from({ length: editor.doc.paraCount(ctx) }, (_, p) => editor.doc.chars(ctx, p).filter((char) => char !== "\ufffc").join("")); });

test("keeps the caret in sight next to floating objects, and deletes there", async ({ app, page }) => {
  await withShapes(app);
  const objects = await app.read((editor) => editor.doc.objects(0).length);
  expect(objects).toBe(3);
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  for (let line = 0; line < 3; line++) {
    await expect(page.locator(".caret")).toBeVisible();
    const box = (await page.locator(".caret").boundingBox())!;
    expect(box.height).toBeGreaterThan(8);
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("Control+End");
  await page.keyboard.type("abcd");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Home");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Delete");
  await expect(page.locator(".toast.error")).toHaveCount(0);
  expect((await lines(app)).at(-1)).toBe("");
  expect(await app.read((editor) => editor.doc.objects(0).length)).toBe(objects);
});

test("leaves an empty form field on its line", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("이름: ");
  await app.menu("넣기", "누름틀");
  await page.getByRole("button", { name: "넣기", exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("다음 줄");
  const field = () => app.read((editor) => { const [one] = editor.doc.fields(); return [one.location.paraIndex, one.value]; });
  expect(await field()).toEqual([0, ""]);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.type("홍길동");
  expect(await field()).toEqual([0, "홍길동"]);
  await expect(page.locator(".field-frame")).toBeVisible();
  expect((await lines(app)).slice(0, 2)).toEqual(["이름: 홍길동", "다음 줄"]);
});

test("saves once, also while a letter is being put together", async ({ app, page }) => {
  await app.start();
  let saves = 0;
  page.on("download", () => saves++);
  // Windows sends the key for the input method first, and then for real.
  await page.evaluate(() => {
    const input = document.querySelector(".ime")!;
    const press = (keyCode: number) => input.dispatchEvent(new KeyboardEvent("keydown", { key: keyCode === 229 ? "Process" : "s", code: "KeyS", keyCode, ctrlKey: true, bubbles: true, cancelable: true }));
    press(229);
    press(83);
  });
  await expect(page.locator(".toast")).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(saves).toBe(1);
});

test("draws pages on whole pixels", async ({ app, page }) => {
  await app.start();
  for (const width of [1361, 1280, 1003]) {
    await page.setViewportSize({ width, height: 801 });
    await page.waitForTimeout(200);
    const { off, scale } = await page.locator(".page canvas").first().evaluate((canvas: HTMLCanvasElement) => {
      const box = canvas.getBoundingClientRect();
      return { off: [box.left, box.top].map((at) => Math.abs(at * devicePixelRatio - Math.round(at * devicePixelRatio))), scale: canvas.width / (box.width * devicePixelRatio) };
    });
    expect(Math.max(...off)).toBeLessThan(0.02);
    expect(scale).toBeCloseTo(1, 4);
  }
});

test("leaves a letter where it was when the mouse goes elsewhere", async ({ app, page, browserName }) => {
  test.skip(browserName !== "chromium", "Uses the DevTools protocol");
  await app.start();
  await page.keyboard.type("abcdef ");
  const input = await page.context().newCDPSession(page);
  const compose = (text: string) => input.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await compose("글");
  const start = (await app.read((editor) => editor.doc.caretRect({ ctx: { t: "body", sec: 0 }, p: 0, o: 0 })))!;
  const at = await app.at({ x: start.x, y: start.y + 7 });
  await page.mouse.click(at.x, at.y);
  await compose("한");
  await input.send("Input.insertText", { text: "한" });
  expect((await lines(app))[0]).toBe("한abcdef 글");
  expect(await app.read((editor) => editor.caret.o)).toBe(1);
});
