// Copies the open fonts into public/fonts with a list of their pieces.
// Each piece covers a range of characters, so a page only loads what it shows.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const fonts = {
  "noto-serif-kr": ["Noto Serif KR", [400, 700]],
  "noto-sans-kr": ["Noto Sans KR", [400, 700]],
  "nanum-gothic": ["Nanum Gothic", [400, 700]],
  "nanum-myeongjo": ["Nanum Myeongjo", [400, 700]],
  "gowun-batang": ["Gowun Batang", [400, 700]],
  "gowun-dodum": ["Gowun Dodum", [400]],
  "black-han-sans": ["Black Han Sans", [400]],
  jua: ["Jua", [400]],
};

rmSync("public/fonts", { recursive: true, force: true });
const list = {};
for (const [id, [family, weights]] of Object.entries(fonts)) {
  const from = `node_modules/@fontsource/${id}`;
  mkdirSync(`public/fonts/${id}`, { recursive: true });
  cpSync(`${from}/LICENSE`, `public/fonts/${id}/LICENSE.txt`);
  const pieces = [];
  for (const weight of weights) {
    const css = readFileSync(`${from}/${weight}.css`, "utf8");
    for (const [face] of css.matchAll(/@font-face\s*{[^}]*}/g)) {
      const file = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(face)?.[1];
      if (!file) continue;
      const range = /unicode-range:\s*([^;]+);/.exec(face)?.[1].replace(/\s+/g, "") ?? "U+0-10FFFF";
      cpSync(`${from}/files/${file}`, `public/fonts/${id}/${file}`);
      pieces.push([`${id}/${file}`, weight, range]);
    }
  }
  list[family] = pieces;
}
writeFileSync("public/fonts/fonts.json", JSON.stringify(list));

const ui = "node_modules/pretendard/dist/web/variable";
mkdirSync("public/fonts/pretendard", { recursive: true });
cpSync(`${ui}/woff2-dynamic-subset`, "public/fonts/pretendard/woff2-dynamic-subset", { recursive: true });
writeFileSync("public/fonts/pretendard/ui.css", readFileSync(`${ui}/pretendardvariable-dynamic-subset.css`, "utf8"));
cpSync("node_modules/pretendard/dist/LICENSE.txt", "public/fonts/pretendard/LICENSE.txt");
console.log(Object.entries(list).map(([name, pieces]) => `${name}: ${pieces.length}`).join("\n"));
