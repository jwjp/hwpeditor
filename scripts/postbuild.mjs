// Adds what the bundler does not make: the policy, the service worker, the sitemap and the licenses.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pages, render, style } from "./pages.mjs";

const base = process.env.BASE ?? "/hwpeditor/";
const out = process.env.OUT ?? "dist";
// The desktop app brings its own policy and needs no offline copy.
const desktop = out !== "dist";
const site = "https://jiwon.io/hwpeditor/";
const read = (path) => readFileSync(path, "utf8");

const policy = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "connect-src 'self'", "manifest-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'",
].join("; ");
const guides = desktop ? [] : pages.flatMap((page) => ["ko", "en"].map((lang) => ({ page, lang, path: `${lang === "ko" ? "" : "en/"}${page.path}/` })));
for (const { page, lang, path } of guides) {
  mkdirSync(join(out, path), { recursive: true });
  writeFileSync(join(out, path, "index.html"), render(page, lang, base));
}
if (!desktop) writeFileSync(`${out}/guide.css`, style);
if (!desktop) for (const page of ["", "en/", ...guides.map(({ path }) => path)].map((path) => `${out}/${path}index.html`)) {
  const html = read(page);
  if (!html.includes('<meta charset="utf-8" />')) throw new Error(`${page}: no place for the policy`);
  writeFileSync(page, html.replace('<meta charset="utf-8" />', `$&\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`));
}

const files = ["", "en/", ...guides.map(({ path }) => path), ...(desktop ? [] : ["guide.css"]), "theme.js", "icon.svg", "fonts/fonts.json", "fonts/pretendard/ui.css", ...readdirSync(`${out}/assets`).filter((name) => !name.endsWith(".wasm")).map((name) => `assets/${name}`)];
const hash = createHash("sha256");
for (const name of files) hash.update(readFileSync(join(out, name === "" || name.endsWith("/") ? `${name}index.html` : name)));
if (!desktop) writeFileSync(`${out}/sw.js`, read("scripts/sw.js").replace("__VERSION__", hash.digest("hex").slice(0, 12)).replace("__FILES__", JSON.stringify(files.map((name) => base + name))));

const links = (path) => `<xhtml:link rel="alternate" hreflang="ko" href="${site}${path}"/><xhtml:link rel="alternate" hreflang="en" href="${site}en/${path}"/>`;
if (!desktop) writeFileSync(`${out}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${["", ...pages.map(({ path }) => `${path}/`)].flatMap((path) => ["", "en/"].map((lang) => `<url><loc>${site}${lang}${path}</loc>${links(path)}</url>`)).join("\n")}\n</urlset>\n`);

const packages = ["@noble/ciphers", "@noble/hashes", "@rhwp/core", "fflate", "hunspell-wasm", "marked", "pretendard", "ssf", ...["noto-serif-kr", "noto-sans-kr", "nanum-gothic", "nanum-myeongjo", "gowun-batang", "gowun-dodum", "black-han-sans", "jua"].map((name) => `@fontsource/${name}`)];
const licenses = packages.map((name) => {
  const folder = join("node_modules", name);
  const { version, license } = JSON.parse(read(join(folder, "package.json")));
  const file = readdirSync(folder, { withFileTypes: true, recursive: false }).filter(({ name: one }) => /^(licen[cs]e|copying|notice|third)/i.test(one))
    .flatMap((one) => (one.isDirectory() ? readdirSync(join(folder, one.name), { recursive: true, withFileTypes: true }).filter((inner) => inner.isFile() && /\.(txt|md)$/i.test(inner.name)).map((inner) => join(inner.parentPath, inner.name)) : [join(folder, one.name)])).map(read);
  if (name === "pretendard") file.push(read("node_modules/pretendard/dist/LICENSE.txt"));
  if (!file.length) throw new Error(`${name}: no license text`);
  return `${"=".repeat(80)}\n${name} ${version} (${license})\n${"=".repeat(80)}\n\n${file.join("\n\n")}`;
});
licenses.push(`${"=".repeat(80)}\nSheetJS 0.20.3 (Apache-2.0)\n${"=".repeat(80)}\n\n${read("src/vendor/LICENSE.sheetjs.txt")}`);
const dictionary = `${"=".repeat(80)}\nhunspell-dict-ko 0.7.94 (GPL-3.0)\n${"=".repeat(80)}\n\nThe Korean dictionary for the spelling check is a separate work. Its data files, spell/ko.aff.bin and\nspell/ko.dic.bin, are the unchanged files of the project, compressed with gzip.\nSource: https://github.com/spellcheck-ko/hunspell-dict-ko/tree/0.7.94\nFull text of the GPL: ${site}spell/GPL-3.0.txt\n\n${read("node_modules/dictionary-ko/license")}`;
writeFileSync(`${out}/licenses.txt`, `한펜 / Hanpen: MIT, see https://github.com/jwjp/hwpeditor\n\nIt includes the following.\n\n${licenses.join("\n\n")}\n\n${dictionary}`);
console.log(`postbuild: ${files.length} files kept for offline use`);
