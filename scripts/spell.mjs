// Packs the Korean dictionary, unchanged, as data files of their own. Pages are served without compressing them otherwise.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

mkdirSync("public/spell", { recursive: true });
for (const kind of ["aff", "dic"]) writeFileSync(`public/spell/ko.${kind}.bin`, gzipSync(readFileSync(`node_modules/dictionary-ko/index.${kind}`), { level: 9 }));
cpSync("node_modules/dictionary-ko/license", "public/spell/LICENSE.txt");
cpSync("licenses/GPL-3.0.txt", "public/spell/GPL-3.0.txt");
