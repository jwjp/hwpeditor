import { violationsOf } from "./axe.ts";
import { expect, test } from "./app.ts";

for (const [format, item] of [["hwpx", "HWPX로 저장"], ["hwp", "HWP로 저장"]] as const) {
  test(`saves and opens ${format}`, async ({ app, page }) => {
    await app.start("회의록");
    await page.keyboard.press("End");
    await page.keyboard.type(" 고침");
    const { name, bytes } = await app.save(item);
    expect(name).toBe(`회의록.${format}`);
    const cells = await app.read((editor) => editor.doc.objects(0).length);
    await app.open(name, bytes);
    await app.ready();
    await expect(page.locator(".badge")).toHaveText(format.toUpperCase());
    expect(await app.text()).toContain("회 의 록 고침");
    expect(await app.read((editor) => editor.doc.objects(0).length)).toBe(cells);
  });
}

test("keeps the number of pages of a long document", async ({ app, page }) => {
  await app.start();
  await app.read((editor) => editor.type(Array.from({ length: 220 }, (_, index) => `${index + 1}번째 문단입니다.`).join("\n")));
  const pages = await app.read((editor) => editor.doc.pageCount);
  expect(pages).toBeGreaterThan(4);
  const { name, bytes } = await app.save("HWPX로 저장");
  await app.open(name, bytes);
  await expect.poll(() => app.read((editor) => editor.format)).toBe("hwpx");
  await app.ready();
  expect(await app.read((editor) => editor.doc.pageCount)).toBe(pages);
  await expect(page.locator(".status")).toContainText(`/ ${pages}쪽`);
});

test("asks for the password", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("비밀 문서");
  await app.menu("파일", "문서 암호");
  await page.getByLabel("새 암호").fill("hanpen1");
  await page.getByLabel("다시 입력").fill("hanpen1");
  await page.getByRole("button", { name: "확인" }).click();
  const { name, bytes } = await app.save("HWPX로 저장");
  await app.open(name, bytes);
  await page.getByLabel("암호", { exact: true }).fill("wrong");
  await page.getByRole("button", { name: "열기", exact: true }).click();
  await expect(page.locator("dialog .error")).toBeVisible();
  await page.getByLabel("암호", { exact: true }).fill("hanpen1");
  await page.getByRole("button", { name: "열기", exact: true }).click();
  await expect(page.locator("dialog")).toBeHidden();
  await app.ready();
  expect(await app.text()).toContain("비밀 문서");
});

test("fills in forms, one or many", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("이름: ");
  await app.menu("넣기", "누름틀");
  await page.getByLabel("필드 이름").fill("이름");
  await page.getByRole("button", { name: "넣기", exact: true }).last().click();
  await page.locator('.rail [data-panel="form"]').click();
  await page.locator(".panel").getByLabel("이름").fill("홍길동");
  await page.keyboard.press("Tab");
  await expect.poll(app.text).toContain("홍길동");
  await page.getByRole("button", { name: "여러 벌 만들기" }).click();
  await page.locator("dialog textarea").fill("이름\n김하나\n이두리");
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "만들기", exact: true }).click();
  expect((await waiting).suggestedFilename()).toMatch(/\.zip$/);
  expect(await app.text()).toContain("홍길동");
});

test("keeps unsaved work", async ({ app, page }) => {
  await app.start();
  await page.keyboard.type("잃어버리면 안 되는 글");
  await page.waitForTimeout(4000);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.locator(".draft")).toBeVisible();
  await page.getByRole("button", { name: "이어서 쓰기" }).click();
  await app.ready();
  expect(await app.text()).toContain("잃어버리면 안 되는 글");
});

test("refuses files that are not documents", async ({ app, page }) => {
  await app.start();
  await app.open("x.hwp", Buffer.from("not a document"));
  await expect(page.locator(".toast.error")).toContainText("한글 문서가 아닙니다");
});

test("prints pages as text", async ({ app, page }) => {
  await page.addInitScript(() => { window.print = () => { document.body.dataset.printed = document.querySelector(".print .sheet svg")?.textContent?.replace(/\s/g, "") ?? ""; }; });
  await app.start("공문");
  await app.menu("파일", "인쇄, PDF로 저장");
  await expect(page.locator("body")).toHaveAttribute("data-printed", /추진/);
});

test("finds commands by name, in English too", async ({ app, page }) => {
  await app.start("Blank", "en/");
  await page.keyboard.press("Control+Shift+p");
  await page.keyboard.type("footnote");
  await page.keyboard.press("Enter");
  expect(await app.read((editor) => editor.ctx.t)).toBe("note");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

for (const theme of ["light", "dark"]) {
  test(`is accessible in the ${theme} theme`, async ({ app, page }) => {
    await page.addInitScript((value) => localStorage.setItem("hanpen-theme", value), theme);
    await page.goto("");
    await expect(page.locator(".template").first()).toBeVisible();
    await page.waitForTimeout(900);
    expect(await violationsOf(page)).toEqual([]);
    await app.start("보고서");
    await page.locator('.rail [data-panel="find"]').click();
    for (const tab of ["글자", "문단", "쪽"]) {
      await page.getByRole("tab", { name: tab }).click();
      expect(await violationsOf(page)).toEqual([]);
    }
  });
}

test("fits a phone", async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await app.start("보고서");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.locator(".inspector")).toBeHidden();
  await page.locator('.rail [data-panel="outline"]').click();
  await expect(page.locator(".panel")).toBeInViewport();
});
