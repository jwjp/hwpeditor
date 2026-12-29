import { strToU8, unzipSync } from "fflate";
import { zipDocument } from "./hwpx.ts";

// Files carry the start of their text and a picture of the first page, for lists of files. The engine
// keeps those of the opened file, so what was deleted or hidden would still be readable there.

export interface Preview { text: string; image: Uint8Array | null }

/** One white dot. */
const BLANK = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEANl9ngAAAAABJRU5ErkJggg=="), (char) => char.charCodeAt(0));

function utf16(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length * 2);
  for (let index = 0; index < text.length; index++) { bytes[index * 2] = text.charCodeAt(index) & 255; bytes[index * 2 + 1] = text.charCodeAt(index) >> 8; }
  return bytes;
}

/** Overwrites streams of a compound file in place. What is new is cut or filled up to the old length, so nothing else has to change. */
export function overwriteStreams(file: Uint8Array, make: (name: string, size: number) => Uint8Array | null): Uint8Array {
  const out = file.slice();
  const view = new DataView(out.buffer);
  const u32 = (at: number) => view.getUint32(at, true);
  if (u32(0) !== 0xe011cfd0) return file;
  const size = 1 << view.getUint16(30, true), small = 1 << view.getUint16(32, true), cutoff = u32(56);
  const at = (sector: number) => (sector + 1) * size;
  const limit = Math.ceil(out.length / size) + 1;
  const tables: number[] = [];
  for (let index = 0; index < 109; index++) if (u32(76 + index * 4) < 0xfffffff0) tables.push(u32(76 + index * 4));
  for (let next = u32(68), turns = 0; next < 0xfffffff0 && turns++ < limit; next = u32(at(next) + size - 4)) for (let index = 0; index < size / 4 - 1; index++) if (u32(at(next) + index * 4) < 0xfffffff0) tables.push(u32(at(next) + index * 4));
  const after = (sector: number) => u32(at(tables[Math.floor(sector / (size / 4))]) + (sector % (size / 4)) * 4);
  const chain = (start: number) => { const list: number[] = []; for (let next = start; next < 0xfffffff0 && list.length < limit; next = after(next)) list.push(next); return list; };
  const folders = chain(u32(48)).flatMap((sector) => Array.from({ length: size / 128 }, (_, index) => at(sector) + index * 128)).filter((entry) => out[entry + 66]);
  const root = folders.find((entry) => out[entry + 66] === 5);
  if (root === undefined) return file;
  const mini = chain(u32(root + 116)), miniTable = chain(u32(60));
  for (const entry of folders) {
    if (out[entry + 66] !== 2) continue;
    const name = String.fromCharCode(...Array.from({ length: Math.max(0, view.getUint16(entry + 64, true) / 2 - 1) }, (_, index) => view.getUint16(entry + index * 2, true)));
    const length = u32(entry + 120);
    const data = make(name, length);
    if (!data) continue;
    const filled = new Uint8Array(length);
    filled.set(data.subarray(0, length));
    if (length >= cutoff) chain(u32(entry + 116)).forEach((sector, index) => out.set(filled.subarray(index * size, (index + 1) * size), at(sector)));
    else for (let next = u32(entry + 116), index = 0; next < 0xfffffff0 && index * small < length; next = u32(at(miniTable[Math.floor(next / (size / 4))]) + (next % (size / 4)) * 4), index++) {
      out.set(filled.subarray(index * small, (index + 1) * small), at(mini[Math.floor((next * small) / size)]) + ((next * small) % size));
    }
  }
  return out;
}

export function refreshPreview(bytes: Uint8Array, format: "hwp" | "hwpx", { text, image }: Preview): Uint8Array {
  const start = text.slice(0, 1000);
  if (format === "hwp") {
    return overwriteStreams(bytes, (name, size) => {
      if (name === "PrvText") return utf16(start.replace(/\n/g, "\r\n").padEnd(size / 2, " "));
      if (name === "PrvImage") return image && image.length <= size ? image : BLANK;
      return null;
    });
  }
  const files = unzipSync(bytes);
  if (!files["Preview/PrvText.txt"] && !files["Preview/PrvImage.png"]) return bytes;
  if (files["Preview/PrvText.txt"]) files["Preview/PrvText.txt"] = strToU8(start.replace(/\n/g, "\r\n") || "\r\n");
  if (files["Preview/PrvImage.png"]) files["Preview/PrvImage.png"] = new Uint8Array(image ?? BLANK);
  return zipDocument(files);
}
