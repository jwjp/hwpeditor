import { makePara, makeSection, makeText, type Model, type Para } from "./model.ts";

/** Whether plain text was most likely written as Markdown. One sign alone also stands in ordinary text. */
export function looksLikeMarkdown(text: string): boolean {
  const signs = [/^#{1,6} \S/m, /\*\*[^\s*](?:[^*\n]*[^\s*])?\*\*/, /^```/m, /^\|?[ \t]*:?-{3,}:?[ \t]*\|/m, /\[[^\]\n]+\]\(https?:[^)\s]+\)/, /\$\$[^$]+\$\$|\\\(.+?\\\)|\\\[[^]+?\\\]/];
  const strong = signs.filter((sign) => sign.test(text)).length;
  const items = text.match(/^[ \t]*(?:[-*+]|\d+\.) \S/gm)?.length ?? 0;
  return strong > 1 || (strong > 0 && (items > 0 || /^#{1,6} \S/m.test(text) || /^```/m.test(text) || /^\|.*\|[ \t]*\n\|?[ \t]*:?-{3,}/m.test(text)));
}

/** Plain text, one paragraph for each line. */
export const fromText = (text: string): Model => ({ sections: [makeSection(text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map((line): Para => makePara(line ? [makeText(line)] : [])))], lists: new Map(), memos: [], lost: 0 });

/** Text files from Korea are often not in UTF-8. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("euc-kr").decode(bytes); }
}
