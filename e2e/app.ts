import { test as base, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

type Hanpen = { hanpen: { editor: import("../src/editor/editor.ts").Editor } };

export class App {
  readonly errors: string[] = [];
  readonly page: Page;
  constructor(page: Page) {
    this.page = page;
    page.on("console", (message) => { if (message.type() === "error") this.errors.push(message.text()); });
    page.on("pageerror", (error) => this.errors.push(error.message));
  }
  async start(template = "빈 문서", path = "") {
    // Files are downloaded instead of opening the system's window.
    await this.page.addInitScript(() => { delete (window as never as Record<string, unknown>).showSaveFilePicker; delete (window as never as Record<string, unknown>).showOpenFilePicker; });
    await this.page.goto(`${path}?debug`);
    await this.page.locator(".template", { hasText: template }).click();
    await this.ready();
  }
  async ready() {
    await expect(this.page.locator(".app")).not.toHaveClass(/at-home/, { timeout: 40_000 });
    await expect(this.page.locator(".progress")).toBeHidden();
    await expect(this.page.locator(".page canvas").first()).toBeVisible();
  }
  /** Runs in the page with the editor. */
  read<T>(run: (editor: Hanpen["hanpen"]["editor"]) => T): Promise<T> {
    return this.page.evaluate(`(${run.toString()})(window.hanpen.editor)`) as Promise<T>;
  }
  text = () => this.read((editor) => { editor.settle(); const all = JSON.parse(editor.doc.raw.getTextFileUnicode()); return (typeof all === "string" ? all : all.text) as string; });
  async menu(menu: string, item: string) {
    await this.page.getByRole("menuitem", { name: menu, exact: true }).click();
    await this.page.locator(".popover .menu > button", { has: this.page.locator(".label", { hasText: new RegExp(`^${item}$`) }) }).click();
  }
  async save(item: string) {
    const waiting = this.page.waitForEvent("download");
    await this.menu("파일", item);
    const download = await waiting;
    return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
  }
  async open(name: string, buffer: Buffer) {
    const chooser = this.page.waitForEvent("filechooser");
    await this.menu("파일", "열기");
    await (await chooser).setFiles({ name, mimeType: "application/octet-stream", buffer });
  }
  async at(p: { x: number; y: number }) {
    const box = (await this.page.locator(".page").first().boundingBox())!;
    return { x: box.x + p.x, y: box.y + p.y };
  }
}
export const test = base.extend<{ app: App }>({
  app: async ({ page }, use) => {
    const app = new App(page);
    await use(app);
    expect(app.errors).toEqual([]);
  },
});
export { expect };
