import { strFromU8, unzipSync } from "fflate";
import { violationsOf } from "./axe.ts";
import { expect, test, type App } from "./app.ts";
import { fillWith } from "./tour.ts";

const type = (app: App, lines: string) => app.page.evaluate((text) => (window as never as { hanpen: { editor: { type(text: string): void } } }).hanpen.editor.type(text), lines);

test("saves as Word and Markdown", async ({ app }) => {
  await app.start();
  await fillWith(app, "notes");
  const word = await app.save("워드\\(DOCX\\)로 저장");
  expect(word.name).toMatch(/\.docx$/);
  const files = unzipSync(word.bytes);
  const read = (name: string) => strFromU8(files[name]);
  expect(read("word/footnotes.xml")).toContain("각주 내용입니다.");
  expect(read("word/comments.xml")).toContain("w:comment ");
  // The equation became a picture.
  expect(Object.keys(files).filter((name) => name.startsWith("word/media/"))).toHaveLength(1);
  const markdown = await app.save("마크다운으로 저장");
  expect(markdown.name).toMatch(/\.md$/);
  expect(markdown.bytes.toString()).toContain("\\frac{- b \\pm \\sqrt{b^{2} - 4 ac}}{2 a}");
  expect(markdown.bytes.toString()).toContain("[^1]: 각주 내용입니다.");
});

test("hides personal data everywhere in the file", async ({ app, page }) => {
  await app.start();
  await type(app, "연락처 010-1234-5678, 주민번호 900101-1234567\n사업자 123-45-67890, 메일 hong@example.com");
  await app.menu("넣기", "각주");
  await page.keyboard.type("담당 010-9876-5432");
  await page.keyboard.press("Escape");
  // A file that was opened carries a preview of its old text and first page.
  const before = await app.save("HWP로 저장");
  await app.open(before.name, before.bytes);
  await expect.poll(() => app.read((editor) => editor.canUndo)).toBe(false);
  await app.menu("도구", "개인정보 가리기");
  await expect(page.locator("dialog")).toContainText("010-****-5432");
  await expect(page.getByLabel(/123-45-67890/)).not.toBeChecked();
  expect(await violationsOf(page)).toEqual([]);
  await page.getByRole("button", { name: "가리기", exact: true }).click();
  await expect(page.locator(".toast").last()).toContainText("4가지를 가렸습니다");
  expect(await app.text()).toContain("연락처 010-****-5678, 주민번호 900101-1******");
  const secrets = ["010-1234-5678", "900101-1234567", "hong@example.com", "010-9876-5432"];
  const hwpx = unzipSync((await app.save("HWPX로 저장")).bytes);
  for (const [name, bytes] of Object.entries(hwpx)) for (const secret of secrets) expect(strFromU8(bytes, true).includes(secret), `${name}: ${secret}`).toBe(false);
  const hwp = (await app.save("HWP로 저장")).bytes;
  for (const secret of secrets) expect(hwp.includes(Buffer.from(secret, "utf16le")), secret).toBe(false);
  await app.menu("편집", "실행 취소");
  expect(await app.text()).toContain("010-1234-5678");
});

test("compares two documents", async ({ app, page }) => {
  await app.start();
  await type(app, "계약서\n계약 기간은 1년으로 한다.\n지울 문단\n끝");
  const old = await app.save("HWPX로 저장");
  await app.menu("편집", "모두 고르기");
  await type(app, "계약서\n계약 기간은 2년으로 한다.\n끝\n덧붙인 문단입니다");
  const chooser = page.waitForEvent("filechooser");
  await app.menu("도구", "다른 문서와 비교");
  await (await chooser).setFiles({ name: "옛 계약서.hwpx", mimeType: "application/octet-stream", buffer: old.bytes });
  const box = page.locator("dialog");
  await expect(box.getByRole("status")).toHaveText("바뀐 문단 1개, 새 문단 1개, 없어진 문단 1개");
  await expect(box.locator("del").first()).toHaveText("1년으로");
  await expect(box.locator("ins").first()).toHaveText("2년으로");
  expect(await violationsOf(page)).toEqual([]);
  await box.getByRole("button", { name: "이전과 이후 바꾸기" }).click();
  await expect(box.locator("del").first()).toHaveText("2년으로");
  await box.getByRole("button", { name: "이전과 이후 바꾸기" }).click();
  await box.locator(".changed").getByRole("button", { name: "문서에서 보기" }).click();
  await expect(page.locator(".find .hint")).toHaveText("1곳에서 찾았습니다");
});

test("checks spelling and corrects whole words", async ({ app, page }) => {
  await app.start();
  await type(app, "몇일 전에 회의가 됬습니다.\n관게자 몇일 뒤 몇일전 안전관리체계를 점검합니다.");
  await app.menu("도구", "맞춤법 검사");
  const panel = page.locator(".panel");
  await expect(panel.getByRole("status")).toHaveText("살펴볼 낱말 4개", { timeout: 20_000 });
  expect(await violationsOf(page)).toEqual([]);
  await panel.getByRole("button", { name: "‘며칠’로 바꾸기" }).click();
  expect(await app.text()).toMatch(/며칠 전에[^]*관게자 며칠 뒤 몇일전/);
  await panel.getByRole("button", { name: "관게자", exact: true }).click();
  await expect(panel.getByRole("button", { name: "‘관계자’로 바꾸기" })).toBeVisible({ timeout: 10_000 });
  await panel.getByRole("button", { name: "‘관게자’를 맞는 말로 기억하기" }).click();
  await panel.getByRole("button", { name: "다시 검사" }).click();
  await expect(panel.getByRole("status")).toHaveText("살펴볼 낱말 2개");
});

test("takes over a document from Officeview", async ({ app, page, context }) => {
  await app.start();
  await type(app, "넘겨받은 문서");
  const { bytes } = await app.save("HWP로 저장");
  await page.goto("licenses.txt");
  const waiting = context.waitForEvent("page");
  await page.evaluate((data) => {
    const other = window.open("/hwpeditor/?handover&debug");
    addEventListener("message", (event) => { if (event.source === other && event.data.type === "hanpen-ready") other!.postMessage({ type: "hanpen-open", name: "받은 문서.hwp", bytes: new Uint8Array(data) }, location.origin); });
  }, [...bytes]);
  const other = await waiting;
  await expect(other.getByLabel("문서 이름")).toHaveValue("받은 문서", { timeout: 40_000 });
  expect(new URL(other.url()).search).toBe("");
});
