import { deflateSync, inflateSync, strFromU8, strToU8, unzipSync } from "fflate";
import { readCompound, writeCompound } from "./compound.ts";
import { zipDocument } from "./hwpx.ts";

// The engine writes a few parts shorter than Hangul does. It reads them back itself, but other
// programs refuse some of them, so they are completed in the finished file.

const BULLET = 24, CTRL = 71;
/** What a record lacks: where, and the bytes. */
function lack(tag: number, data: Uint8Array): [number, number[]] | null {
  // The number of a picture for the bullet takes two bytes, not one.
  if (tag === BULLET && data.length === 24) return [22, [0]];
  if (tag !== CTRL) return null;
  const kind = String.fromCharCode(data[3], data[2], data[1], data[0]);
  // Whether a table may be split between pages stands before its description, which is empty here.
  if (kind === "tbl " && data.length === 42 && !data[40] && !data[41]) return [40, [0, 0, 0, 0]];
  // Headers and footers end with a number.
  if ((kind === "head" || kind === "foot") && data.length === 8) return [8, [1, 0, 0, 0]];
  return null;
}
/** Completes the records of a stream, or returns null if nothing is missing. */
export function mendRecords(stream: Uint8Array): Uint8Array | null {
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength), parts: Uint8Array[] = [];
  let from = 0;
  for (let at = 0; at + 4 <= stream.length;) {
    const head = view.getUint32(at, true), long = head >>> 20 === 0xfff, start = at + (long ? 8 : 4);
    if (start > stream.length) return null;
    const size = long ? view.getUint32(at + 4, true) : head >>> 20, end = start + size;
    if (end > stream.length) return null;
    const missing = lack(head & 1023, stream.subarray(start, end));
    if (missing) {
      const [place, bytes] = missing, next = new Uint8Array(4);
      // These records are all short.
      new DataView(next.buffer).setUint32(0, ((head & 0xfffff) | ((size + bytes.length) << 20)) >>> 0, true);
      parts.push(stream.subarray(from, at), next, stream.subarray(start, start + place), Uint8Array.from(bytes));
      from = start + place;
    }
    at = end;
  }
  if (!parts.length) return null;
  parts.push(stream.subarray(from));
  const out = new Uint8Array(parts.reduce((sum, one) => sum + one.length, 0));
  parts.reduce((at, one) => { out.set(one, at); return at + one.length; }, 0);
  return out;
}

/** Returns the same bytes if nothing had to be done. Protected files stay as they are. */
export function mendHwp(file: Uint8Array): Uint8Array {
  const compound = readCompound(file), head = compound?.streams.get("FileHeader");
  if (!compound || !head || head.length < 40 || head[36] & 0b110) return file;
  const packed = !!(head[36] & 1);
  let changed = false;
  for (const [name, data] of compound.streams) {
    if (!/^(DocInfo|BodyText\/Section\d+)$/.test(name)) continue;
    const mended = mendRecords(packed ? inflateSync(data) : data);
    if (!mended) continue;
    compound.streams.set(name, packed ? deflateSync(mended) : mended);
    changed = true;
  }
  return changed ? writeCompound(compound) : file;
}

/** Hangul keeps the address of a link once more by itself, and what kind of link it is. */
function mendLink(all: string, command: string): string {
  const url = /^(https?\\:.*?)(?:;\d+)*;?$/.exec(command)?.[1].replace(/\\(.)/g, "$1");
  const more = url ? [["Path", url], ["Category", "HWPHYPERLINK_TYPE_URL"], ["TargetType", "HWPHYPERLINK_TARGET_BOOKMARK"], ["DocOpenType", "HWPHYPERLINK_JUMP_CURRENTTAB"]] : [];
  return all.replace('<hp:parameters cnt="1"', `<hp:parameters cnt="${2 + more.length}"`).replace("<hp:stringParam", '<hp:integerParam name="Prop">0</hp:integerParam><hp:stringParam')
    .replace("</hp:parameters>", () => `${more.map(([name, value]) => `<hp:stringParam name="${name}">${value}</hp:stringParam>`).join("")}</hp:parameters>`);
}
export function mendXml(xml: string): string {
  const fields = new Set<string>();
  return xml
    .replace(/<hp:fieldBegin\b[^>]*type="HYPERLINK"[^>]*><hp:parameters cnt="1"[^>]*><hp:stringParam name="Command">([^<]*)<\/hp:stringParam><\/hp:parameters>/g, mendLink)
    .replace(/<hp:ellipse\b(?![^>]*\bhasArcPr=)([^>]*)>/g, '<hp:ellipse$1 intervalDirty="0" hasArcPr="0" arcType="NORMAL">')
    .replace(/<hp:sz\b(?![^>]*\bprotect=)([^>]*?)(\/?)>/g, '<hp:sz$1 protect="0"$2>')
    .replace(/<hp:fieldBegin id="(\d+)"(?![^>]*\bfieldid=)([^>]*)>/g, (_, id: string, rest: string) => { fields.add(id); return `<hp:fieldBegin id="${id}"${rest}${/\bzorder=/i.test(rest) ? "" : ' zorder="-1"'} fieldid="${id}">`; })
    .replace(/<hp:fieldEnd beginIDRef="(\d+)"(?![^>]*\bfieldid=)([^>]*?)(\/?)>/g, (all, id: string, rest: string, end: string) => (fields.has(id) ? `<hp:fieldEnd beginIDRef="${id}"${rest} fieldid="${id}"${end}>` : all));
}
export function mendHwpx(file: Uint8Array): Uint8Array {
  const files = unzipSync(file);
  let changed = false;
  for (const [name, data] of Object.entries(files)) {
    if (!/^Contents\/section\d+\.xml$/.test(name)) continue;
    const xml = strFromU8(data), mended = mendXml(xml);
    if (mended === xml) continue;
    files[name] = strToU8(mended);
    changed = true;
  }
  return changed ? zipDocument(files) : file;
}
