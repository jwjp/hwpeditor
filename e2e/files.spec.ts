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

for (const [format, item] of [["hwpx", "HWPX로 저장"], ["hwp", "HWP로 저장"]] as const) {
  test(`keeps the pages of a long ${format} document`, async ({ app, page }) => {
    await app.start();
    const text = "국민의 모든 자유와 권리는 국가안전보장 질서유지 또는 공공복리를 위하여 필요한 경우에 한하여 법률로써 제한할 수 있으며 ".repeat(4);
    await page.evaluate((lines) => (window as never as { hanpen: { editor: { type(text: string): void } } }).hanpen.editor.type(lines), Array<string>(120).fill(text).join("\n"));
    const pages = await app.read((editor) => editor.doc.pageCount);
    expect(pages).toBeGreaterThan(10);
    const { name, bytes } = await app.save(item);
    await app.open(name, bytes);
    await expect.poll(() => app.read((editor) => editor.canUndo)).toBe(false);
    await app.ready();
    expect(await app.read((editor) => editor.doc.pageCount)).toBe(pages);
    await expect(page.locator(".status")).toContainText(`/ ${pages}쪽`);
  });
}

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
  // More than one letter typed into a field stays in it.
  await app.read((editor) => { const [field] = editor.doc.fields(); const pos = editor.doc.posOfField(field); editor.select({ ...pos, o: pos.o + 3 }); });
  await page.locator(".ime").focus();
  await page.keyboard.type(" Kim");
  expect(await app.read((editor) => editor.doc.fields()[0].value)).toBe("홍길동 Kim");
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

test("keeps unsaved work of a protected document, locked", async ({ app, page }) => {
  const draft = () => page.evaluate(() => new Promise<{ locked: boolean; start: string } | null>((resolve) => {
    const request = indexedDB.open("hanpen");
    request.onsuccess = () => {
      const all = request.result.transaction("drafts").objectStore("drafts").getAll();
      all.onsuccess = () => { request.result.close(); const one = all.result[0]; resolve(one ? { locked: !!one.lock, start: String.fromCharCode(...one.bytes.subarray(0, 2)) } : null); };
    };
  }));
  await app.start();
  await page.keyboard.type("잠근 글");
  await expect.poll(draft, { timeout: 15_000 }).toEqual({ locked: false, start: "PK" });
  await app.menu("파일", "문서 암호");
  await page.getByLabel("새 암호").fill("hanpen1");
  await page.getByLabel("다시 입력").fill("hanpen1");
  await page.getByRole("button", { name: "확인" }).click();
  await expect.poll(async () => (await draft())?.locked).toBe(true);
  expect((await draft())!.start).not.toBe("PK");

  page.on("dialog", (dialog) => void dialog.accept());
  // Twice, because continued work is not saved yet either.
  for (let round = 0; round < 2; round++) {
    await page.reload();
    await page.getByRole("button", { name: "이어서 쓰기" }).click();
    if (!round) {
      await page.getByLabel("암호", { exact: true }).fill("wrong");
      await page.getByRole("button", { name: "열기", exact: true }).click();
      await expect(page.locator("dialog .error")).toBeVisible();
    }
    await page.getByLabel("암호", { exact: true }).fill("hanpen1");
    await page.getByRole("button", { name: "열기", exact: true }).click();
    await app.ready();
    expect(await app.text()).toContain("잠근 글");
    expect(await app.read((editor) => [editor.password, editor.dirty])).toEqual(["hanpen1", true]);
    await expect.poll(async () => (await draft())?.locked).toBe(true);
  }
});

test("refuses files that are not documents", async ({ app, page }) => {
  await app.start();
  await app.open("x.hwp", Buffer.from("not a document"));
  await expect(page.locator(".toast.error")).toContainText("열 수 없는 파일입니다");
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
    await page.locator(".template", { hasText: "보고서" }).click();
    await app.ready();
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

test("works offline after the first visit", async ({ app, page, context, browserName }) => {
  test.skip(browserName !== "chromium", "The others cannot be taken offline together with their service workers here");
  await app.start();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    while (!(await (await caches.open("hanpen-engine")).keys()).length) await new Promise((resolve) => setTimeout(resolve, 100));
  });
  await page.waitForTimeout(500);
  await context.setOffline(true);
  await app.start("Blank", "en/");
  await page.keyboard.type("offline");
  expect(await app.text()).toContain("offline");
  // Fonts that were not needed before may be missing now.
  app.errors.length = 0;
});
