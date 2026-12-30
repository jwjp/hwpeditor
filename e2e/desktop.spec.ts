import { expect, test } from "./app.ts";

test("the app saves dropped files in place and keeps work in other windows through an update", async ({ app, page, browserName }) => {
  test.skip(browserName !== "chromium", "The app runs in WebView2.");
  await app.start();
  await page.keyboard.type("처음 글");
  const { bytes } = await app.save("HWPX로 저장");

  // What the Rust side answers.
  await page.addInitScript(() => {
    const calls: [string, unknown, unknown][] = [];
    let unsavedElsewhere = true;
    Object.assign(window, {
      calls,
      __TAURI__: { core: { invoke: async (command: string, input: unknown, options: unknown) => {
        calls.push([command, input, options]);
        if (command === "prepare_update") return "9.9.9";
        if (command === "install_update" && unsavedElsewhere) { unsavedElsewhere = false; throw "unsaved"; }
        return null;
      } } },
    });
    const answer = () => dispatchEvent(new CustomEvent("shelldrop", { detail: { token: "abc", name: "떨어뜨린 글.hwpx" } }));
    Object.defineProperty(window, "chrome", { value: { webview: { postMessageWithAdditionalObjects: answer } } });
  });
  // Documents are sent as bytes, and their token as a header.
  const calls = (name: string) => page.evaluate((name) => (window as never as { calls: [string, unknown, { headers: unknown }][] }).calls
    .filter(([command]) => command === name)
    .map(([, input, options]) => (input instanceof Uint8Array ? options.headers : input)), name);
  await page.goto("?debug");
  await page.evaluate((bytes) => {
    const files = new DataTransfer();
    files.items.add(new File([new Uint8Array(bytes)], "떨어뜨린 글.hwpx"));
    dispatchEvent(new DragEvent("drop", { dataTransfer: files, cancelable: true }));
  }, [...bytes]);
  await app.ready();
  await expect.poll(async () => (await calls("show_state")).at(-1)).toMatchObject({ unsaved: false, token: "abc" });

  await page.keyboard.type("더 쓴 글 ");
  await expect.poll(async () => (await calls("show_state")).at(-1)).toMatchObject({ unsaved: true, token: "abc" });
  await page.keyboard.press("Control+s");
  await expect.poll(() => calls("save_document")).toEqual([{ token: "abc" }]);

  const install = page.getByRole("button", { name: "다시 시작해 설치" });
  await install.click({ timeout: 20_000 });
  await expect(page.locator(".toast", { hasText: "다른 창에 저장하지 않은 내용" })).toBeVisible();
  await install.click();
  await expect.poll(async () => (await calls("install_update")).length).toBe(2);
  await expect(install).toBeHidden();
});
