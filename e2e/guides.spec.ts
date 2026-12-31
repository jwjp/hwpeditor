import { expect, test } from "@playwright/test";
import { pages } from "../scripts/pages.mjs";
import { violationsOf } from "./axe.ts";

test("pages about single tasks lead to the editor and to each other", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  for (const { path, ko, en } of pages) for (const [lang, one] of [["", ko], ["en/", en]] as const) {
    await page.goto(`${lang}${path}/`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(one.heading);
    expect(one.title.length).toBeLessThan(75);
    expect(await violationsOf(page)).toEqual([]);
    await expect(page.locator("main nav a")).toHaveCount(pages.length - 1);
    for (const link of await page.locator(".button, .mark, main nav a, header a[hreflang]").evaluateAll((all) => all.map((one) => (one as HTMLAnchorElement).href))) expect((await page.request.get(link)).status(), link).toBe(200);
  }
  expect(errors).toEqual([]);
  await page.goto("");
  await expect(page.locator(".guides a")).toHaveText(pages.map(({ ko }) => ko.name));
  await page.locator(".guides a").first().click();
  await expect(page).toHaveURL(/word-to-hwp\/$/);
});
