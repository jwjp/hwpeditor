import { length } from "../util.ts";

// Checks text against the rules for official documents: the order of item signs, how dates and times
// are written, and the word that marks the end (Enforcement Rule of the Regulation on Administrative Work).

export type Rule = "item" | "date" | "time" | "attach" | "end";
/** `from` and `to` count characters of the paragraph. Without `fix`, only the user can tell what is right. */
export interface Finding { rule: Rule; p: number; from: number; to: number; old: string; fix?: string }

const SYLLABLES = "가나다라마바사아자차카타파하", CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳", ROUND = "㉮㉯㉰㉱㉲㉳㉴㉵㉶㉷㉸㉹㉺㉻";
const SIGNS: [RegExp, (n: number) => string, (sign: string) => number][] = [
  [/^\d{1,2}\.(?=\s)/, (n) => `${n}.`, (sign) => parseInt(sign)],
  [/^[가나다라마바사아자차카타파하]\.(?=\s)/, (n) => `${SYLLABLES[n - 1]}.`, (sign) => SYLLABLES.indexOf(sign[0]) + 1],
  [/^\d{1,2}\)/, (n) => `${n})`, (sign) => parseInt(sign)],
  [/^[가나다라마바사아자차카타파하]\)/, (n) => `${SYLLABLES[n - 1]})`, (sign) => SYLLABLES.indexOf(sign[0]) + 1],
  [/^\(\d{1,2}\)/, (n) => `(${n})`, (sign) => parseInt(sign.slice(1))],
  [/^\([가나다라마바사아자차카타파하]\)/, (n) => `(${SYLLABLES[n - 1]})`, (sign) => SYLLABLES.indexOf(sign[1]) + 1],
  [/^[①-⑳]/, (n) => CIRCLED[n - 1], (sign) => CIRCLED.indexOf(sign) + 1],
  [/^[㉮-㉻]/, (n) => ROUND[n - 1], (sign) => ROUND.indexOf(sign) + 1],
];
const DATE = /(?<![\d.\-/제])((?:19|20)\d\d)(?:\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일|\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})(?:\s*\.)?|-(\d{1,2})-(\d{1,2})|\/(\d{1,2})\/(\d{1,2}))(?![\d\-/호]|\.\d)/g;
const TIME = /(오전|오후)\s*(\d{1,2})(?:\s*시(?!\s*(?:간|반))(?:\s*(\d{1,2})\s*분)?|:(\d\d))|(?<!\d)(\d{1,2})\s*시\s*(\d{1,2})\s*분/g;
const two = (n: number) => String(n).padStart(2, "0");

type Add = (rule: Rule, p: number, at: number, old: string, fix?: string) => void;
function collect(lines: string[]): { found: Finding[]; add: Add } {
  const found: Finding[] = [];
  return { found, add: (rule, p, at, old, fix) => {
    if (fix === old) return;
    const from = length(lines[p].slice(0, at));
    found.push({ rule, p, from, to: from + length(old), old, fix });
  } };
}
function checkTimes(line: string, p: number, add: Add) {
  for (const match of line.matchAll(DATE)) {
    const [year, month, day] = match.slice(1).filter((part) => part !== undefined).map(Number);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) add("date", p, match.index, match[0], `${year}. ${month}. ${day}.`);
  }
  for (const match of line.matchAll(TIME)) {
    const [, half, a, b, c, d, e] = match;
    const hour = Number(a ?? d), minute = Number(b ?? c ?? e ?? 0);
    if (minute > 59 || (half ? hour < 1 || hour > 12 : hour > 23)) continue;
    add("time", p, match.index, match[0], `${two(half ? (hour % 12) + (half === "오후" ? 12 : 0) : hour)}:${two(minute)}`);
  }
}
/** Dates and times in a cell. The other rules are about the text around the tables. */
export function checkCell(lines: string[]): Finding[] {
  const { found, add } = collect(lines);
  lines.forEach((line, p) => checkTimes(line, p, add));
  return found.sort((a, b) => a.p - b.p || a.from - b.from);
}
/** The list of attachments: two spaces after its name instead of a colon, and how many there are of each. */
function checkAttachments(lines: string[], add: Add) {
  const amount = /\d+\s*(부|매|장|권|개|점|통|건|식)/;
  lines.forEach((line, p) => {
    const match = /^(\s*붙\s?임)(\s*[::]\s*| +)(?=\S)/.exec(line);
    if (!match) return;
    const [, name, gap] = match, rest = line.slice(match[0].length), numbered = /^\d{1,2}\.\s/.test(rest), colon = /[::]/.test(gap);
    // Sentences may start with the word too.
    if (!numbered && !colon && !/\d+\s*(부|매|권)\s*\.?\s*(끝\s*\.?)?\s*$/.test(rest)) return;
    if (!gap.includes("\t")) add("attach", p, name.length, gap, "  ");
    for (let at = p; at < lines.length && (at === p || /^\s*\d{1,2}\.\s/.test(lines[at])); at++) {
      const start = at === p ? match[0].length : lines[at].length - lines[at].trimStart().length, text = lines[at].slice(start).trimEnd();
      if (text && !amount.test(text)) add("attach", at, start, text);
    }
  });
}

/** Checks the paragraphs of a section. Lines without text count too, so that the numbers fit. */
export function checkOfficial(lines: string[]): Finding[] {
  const { found, add } = collect(lines);

  // `level` is what the sign says, `right` the level that it should have, `n` the number that it should have.
  let open: { level: number; right: number; n: number }[] = [];
  lines.forEach((line, p) => {
    const start = line.length - line.trimStart().length, text = line.slice(start);
    if (!/^\d{4}\./.test(text)) for (const [level, [pattern, , numberOf]] of SIGNS.entries()) {
      const sign = pattern.exec(text)?.[0];
      if (!sign) continue;
      let before: (typeof open)[number] | undefined;
      while (open.length && open[open.length - 1].level >= level) { const last = open.pop()!; before = last.level === level ? last : undefined; }
      const above = open[open.length - 1], right = above ? above.right + 1 : before?.right ?? level;
      const said = numberOf(sign), n = before ? (said === 1 && !above ? 1 : before.n + 1) : above ? 1 : said;
      const fix = SIGNS[right]?.[1](n);
      if (fix && fix !== "undefined.") add("item", p, start, sign, fix);
      open.push({ level, right, n });
      break;
    }
    checkTimes(line, p, add);
  });
  checkAttachments(lines, add);

  // "끝." follows the last character after the width of one letter, which is two spaces.
  const isEnd = lines.findLastIndex((line) => /(^|[\s.)\]」부])끝\s*\.\s*$|[.)\]」]\s*끝\s*$/.test(line));
  if (isEnd >= 0) {
    const [sign] = /\s*끝\s*\.?\s*$/.exec(lines[isEnd])!;
    const front = lines[isEnd].slice(0, lines[isEnd].length - sign.length);
    if (!front.trim()) { if (sign.trim() !== "끝.") add("end", isEnd, front.length, sign, "  끝."); } else add("end", isEnd, front.length, sign, "  끝.");
  } else {
    // Behind the text may stand the sender and such, so only a list of attachments shows where the end is.
    const list = lines.findLastIndex((line) => /^\s*붙\s*임(\s|:|$)/.test(line));
    let last = list;
    if (list >= 0) while (last + 1 < lines.length && /^\s*\d{1,2}\.\s/.test(lines[last + 1])) last++;
    if (last >= 0 && lines[last].trim()) add("end", last, lines[last].trimEnd().length, lines[last].slice(lines[last].trimEnd().length), "  끝.");
    else { const text = lines.findLastIndex((line) => line.trim()); if (text >= 0) add("end", text, 0, lines[text]); }
  }
  return found.sort((a, b) => a.p - b.p || a.from - b.from);
}
