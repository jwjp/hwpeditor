import { unzipSync, zipSync, type Zippable } from "fflate";

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/**
 * Line positions count from the top of a page or column. The engine writes them on and on for new
 * text, and readers that trust them would start pages in the wrong places. Without positions, every
 * reader works out the lines itself, so the wrong ones are left out.
 */
export function cleanLines(xml: string): string {
  const sizes = [...xml.matchAll(/<hp:pagePr\b[^>]*>/g)].flatMap(([tag]) => [...tag.matchAll(/\b(?:height|width)="(\d+)"/g)].map(([, size]) => Number(size)));
  const height = Math.max(0, ...sizes);
  if (!height) return xml;
  const arrays = /<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g;
  const beyond = (array: string) => [...array.matchAll(/\bvertpos="(-?\d+)"/g)].some(([, at]) => Number(at) > height);
  if (![...xml.matchAll(arrays)].some(([array]) => beyond(array))) return xml;
  return xml.replace(arrays, (array) => (beyond(array) ? "" : array));
}

export function cleanHwpx(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  let changed = false;
  for (const [name, data] of Object.entries(files)) {
    if (!/^Contents\/section\d+\.xml$/.test(name)) continue;
    const xml = decoder.decode(data);
    const clean = cleanLines(xml);
    if (clean === xml) continue;
    files[name] = encoder.encode(clean);
    changed = true;
  }
  return changed ? zipDocument(files) : bytes;
}

export function zipDocument(files: Record<string, Uint8Array>): Uint8Array {
  // The type has to come first and uncompressed.
  const { mimetype, ...rest } = files;
  const zip: Zippable = mimetype ? { mimetype: [mimetype, { level: 0 }] } : {};
  for (const [name, data] of Object.entries(rest)) zip[name] = [data, { level: 6 }];
  return zipSync(zip);
}
