export type Part = [type: "same" | "gone" | "new", text: string];
export interface Row { type: "same" | "changed" | "gone" | "new"; old: Part[]; new: Part[] }

/** The pairs of equal entries, by Myers' method. Gives up on lists that have little in common. */
function matches<T>(a: T[], b: T[], limit = 3000): [number, number][] {
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const pairs: [number, number][] = Array.from({ length: start }, (_, index) => [index, index]);
  const n = endA - start, m = endB - start;
  const steps: Map<number, number>[] = [];
  const far = new Map<number, number>([[1, 0]]);
  search: for (let d = 0; d <= Math.min(n + m, limit) && n && m; d++) {
    steps.push(new Map(far));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (far.get(k - 1) ?? -1) < (far.get(k + 1) ?? -1)) ? far.get(k + 1) ?? 0 : (far.get(k - 1) ?? 0) + 1;
      while (x < n && x - k < m && a[start + x] === b[start + x - k]) x++;
      far.set(k, x);
      if (x < n || x - k < m) continue;
      // Goes back over the steps that led here.
      const middle: [number, number][] = [];
      let at = n, to = m;
      for (let back = d; back >= 0; back--) {
        const before = steps[back], line = at - to;
        const from = line === -back || (line !== back && (before.get(line - 1) ?? -1) < (before.get(line + 1) ?? -1)) ? line + 1 : line - 1;
        const x0 = back ? before.get(from) ?? 0 : 0, y0 = back ? x0 - from : 0;
        while (at > x0 && to > y0) middle.push([start + --at, start + --to]);
        at = x0; to = y0;
      }
      pairs.push(...middle.reverse());
      break search;
    }
  }
  for (let index = 0; endA + index < a.length; index++) pairs.push([endA + index, endB + index]);
  return pairs;
}

const words = (text: string) => text.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
function compareWords(old: string, now: string): { old: Part[]; new: Part[]; alike: number } {
  const a = words(old), b = words(now);
  const pairs = matches(a, b, 400);
  const build = (list: string[], same: Set<number>, type: "gone" | "new") => {
    const parts: Part[] = [];
    list.forEach((word, index) => {
      const kind = same.has(index) ? "same" : type;
      const last = parts[parts.length - 1];
      if (last?.[0] === kind) last[1] += word;
      else parts.push([kind, word]);
    });
    return parts;
  };
  const common = pairs.reduce((sum, [index]) => sum + a[index].trim().length, 0);
  return { old: build(a, new Set(pairs.map(([one]) => one)), "gone"), new: build(b, new Set(pairs.map(([, one]) => one)), "new"), alike: common / Math.max(1, old.replace(/\s/g, "").length, now.replace(/\s/g, "").length) };
}

/** Compares two texts line by line, and the lines that were changed word by word. */
export function compareLines(old: string[], now: string[]): Row[] {
  const rows: Row[] = [];
  let a = 0, b = 0;
  for (const [toA, toB] of [...matches(old, now), [old.length, now.length] as [number, number]]) {
    while (a < toA || b < toB) {
      if (a < toA && b < toB) {
        // The next lines that look alike belong together; those before them were added or removed.
        const near = [0, 1, 2, 3, 4].flatMap((step) => [[a + step, b], [a, b + step]]).find(([x, y]) => x < toA && y < toB && compareWords(old[x], now[y]).alike > 0.4);
        if (near?.[0] === a && near[1] === b) {
          const { old: before, new: after } = compareWords(old[a++], now[b++]);
          rows.push({ type: "changed", old: before, new: after });
          continue;
        }
        if (near ? near[0] > a : true) { rows.push({ type: "gone", old: [["gone", old[a++]]], new: [] }); continue; }
      } else if (a < toA) { rows.push({ type: "gone", old: [["gone", old[a++]]], new: [] }); continue; }
      rows.push({ type: "new", old: [], new: [["new", now[b++]]] });
    }
    if (a < old.length && b < now.length) rows.push({ type: "same", old: [["same", old[a++]]], new: [["same", now[b++]]] });
  }
  return rows;
}
