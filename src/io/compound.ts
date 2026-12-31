// HWP files are compound files: a small file system with streams in it.

const END = 0xfffffffe, FREE = 0xffffffff, FAT = 0xfffffffd, DIFAT = 0xfffffffc, SIZE = 512, SMALL = 64, CUTOFF = 4096, IN_HEADER = 109;

export interface Compound {
  /** The path of a stream, such as `BodyText/Section0`, and its content. */
  streams: Map<string, Uint8Array>;
  /** The entries as they stand in the file. They keep the order and the names. */
  folder: Uint8Array;
  places: Map<string, number>;
}

export function readCompound(file: Uint8Array): Compound | null {
  if (file.length < SIZE) return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength), u32 = (at: number) => (at + 4 <= file.length ? view.getUint32(at, true) : FREE);
  if (u32(0) !== 0xe011cfd0) return null;
  const size = 1 << view.getUint16(30, true), small = 1 << view.getUint16(32, true), at = (sector: number) => (sector + 1) * size, per = size / 4;
  if (size !== 512 && size !== 4096) return null;
  const limit = Math.ceil(file.length / size) + 1, tables: number[] = [];
  const note = (sector: number) => { if (sector < DIFAT) tables.push(sector); };
  for (let index = 0; index < IN_HEADER; index++) note(u32(76 + index * 4));
  for (let next = u32(68), left = Math.min(limit, u32(72)); next < DIFAT && left > 0; next = u32(at(next) + size - 4), left--) for (let index = 0; index < per - 1; index++) note(u32(at(next) + index * 4));
  const chain = (start: number) => { const list: number[] = []; for (let next = start; next < DIFAT && list.length < limit; next = u32(at(tables[Math.floor(next / per)] ?? limit) + (next % per) * 4)) list.push(next); return list; };
  const join = (sectors: number[]) => { const out = new Uint8Array(sectors.length * size); sectors.forEach((sector, index) => out.set(file.subarray(at(sector), at(sector) + size), index * size)); return out; };
  const folder = join(chain(u32(48))), entries = new DataView(folder.buffer);
  if (folder[66] !== 5) return null;
  const mini = join(chain(entries.getUint32(116, true))), miniTable = join(chain(u32(60))), miniView = new DataView(miniTable.buffer);
  const streams = new Map<string, Uint8Array>(), places = new Map<string, number>(), seen = new Set<number>();
  const visit = (index: number, path: string) => {
    const entry = index * 128;
    if (index === FREE || entry + 128 > folder.length || seen.has(index)) return;
    seen.add(index);
    const name = path + String.fromCharCode(...Array.from({ length: Math.max(0, Math.min(32, entries.getUint16(entry + 64, true) / 2) - 1) }, (_, char) => entries.getUint16(entry + char * 2, true)));
    visit(entries.getUint32(entry + 68, true), path);
    visit(entries.getUint32(entry + 72, true), path);
    if (folder[entry + 66] === 1) visit(entries.getUint32(entry + 76, true), `${name}/`);
    if (folder[entry + 66] !== 2) return;
    const start = entries.getUint32(entry + 116, true), length = entries.getUint32(entry + 120, true);
    let data: Uint8Array;
    if (length >= CUTOFF) data = join(chain(start)).subarray(0, length);
    else {
      data = new Uint8Array(length);
      for (let next = start, done = 0; next < DIFAT && done < length; next = next * 4 + 4 <= miniTable.length ? miniView.getUint32(next * 4, true) : END, done += small) data.set(mini.subarray(next * small, Math.min((next + 1) * small, next * small + length - done)), done);
    }
    places.set(name, entry);
    streams.set(name, data);
  };
  visit(entries.getUint32(76, true), "");
  return { streams, folder, places };
}

/** Writes the streams anew. They may have become longer or shorter, but there must be the same ones. */
export function writeCompound({ streams, folder: old, places }: Compound): Uint8Array {
  const folder = old.slice(), entries = new DataView(folder.buffer);
  const parts: Uint8Array[] = [], next: number[] = [], miniNext: number[] = [], minis: Uint8Array[] = [];
  const pad = (data: Uint8Array, unit: number) => { if (data.length % unit === 0) return data; const out = new Uint8Array(Math.ceil(data.length / unit) * unit); out.set(data); return out; };
  /** Notes a chain of sectors and returns where it starts. */
  const link = (table: number[], count: number) => { const start = table.length; for (let index = 1; index <= count; index++) table.push(index === count ? END : start + index); return count ? start : END; };
  const put = (data: Uint8Array) => { const full = pad(data, SIZE); if (full.length) parts.push(full); return link(next, full.length / SIZE); };
  for (const [name, data] of streams) {
    const entry = places.get(name)!;
    let start: number;
    if (data.length >= CUTOFF) start = put(data);
    else { const full = pad(data, SMALL); minis.push(full); start = link(miniNext, full.length / SMALL); }
    entries.setUint32(entry + 116, start, true);
    entries.setUint32(entry + 120, data.length, true);
    entries.setUint32(entry + 124, 0, true);
  }
  const words = (numbers: number[], fill: number) => { const out = new Uint8Array(Math.ceil(numbers.length / 128) * SIZE), view = new DataView(out.buffer); for (let index = 0; index < out.length / 4; index++) view.setUint32(index * 4, numbers[index] ?? fill, true); return out; };
  const mini = new Uint8Array(minis.reduce((sum, one) => sum + one.length, 0));
  minis.reduce((at, one) => { mini.set(one, at); return at + one.length; }, 0);
  entries.setUint32(116, put(mini), true);
  entries.setUint32(120, mini.length, true);
  entries.setUint32(124, 0, true);
  const miniTable = words(miniNext, FREE), miniStart = put(miniTable), folderStart = put(folder);
  // The tables list themselves too.
  let tables = 0, lists = 0;
  for (;;) {
    const need = Math.ceil((next.length + tables + lists) / 128), more = Math.ceil(Math.max(0, need - IN_HEADER) / 127);
    if (need === tables && more === lists) break;
    [tables, lists] = [need, more];
  }
  const first = next.length, places2 = Array.from({ length: tables }, (_, index) => first + index), listStart = first + tables;
  for (let index = 0; index < tables; index++) next.push(FAT);
  for (let index = 0; index < lists; index++) next.push(DIFAT);
  parts.push(words(next, FREE));
  if (lists) parts.push(words(Array.from({ length: lists }, (_, list) => [...Array.from({ length: 127 }, (_, index) => places2[IN_HEADER + list * 127 + index] ?? FREE), list === lists - 1 ? END : listStart + list + 1]).flat(), FREE));

  const head = new Uint8Array(SIZE).fill(255, 76), view = new DataView(head.buffer);
  head.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  for (const [at, value] of [[24, 0x3e], [26, 3], [28, 0xfffe], [30, 9], [32, 6]]) view.setUint16(at, value, true);
  for (const [at, value] of [[44, tables], [48, folderStart], [56, CUTOFF], [60, miniStart], [64, miniTable.length / SIZE], [68, lists ? listStart : END], [72, lists]]) view.setUint32(at, value, true);
  places2.slice(0, IN_HEADER).forEach((sector, index) => view.setUint32(76 + index * 4, sector, true));
  const out = new Uint8Array(SIZE + parts.reduce((sum, one) => sum + one.length, 0));
  out.set(head);
  parts.reduce((at, one) => { out.set(one, at); return at + one.length; }, SIZE);
  return out;
}
