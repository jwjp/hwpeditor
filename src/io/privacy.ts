export type Kind = "resident" | "phone" | "email" | "card" | "account" | "passport" | "license" | "business";
export interface Found { kind: Kind; text: string; count: number }

const cardIsValid = (digits: string) => [...digits].reverse().reduce((sum, digit, index) => { const value = Number(digit) * (index % 2 ? 2 : 1); return sum + (value > 9 ? value - 9 : value); }, 0) % 10 === 0;
const digitsOf = (text: string) => text.replace(/\D/g, "");

// The first pattern that takes a piece of text keeps it.
const PATTERNS: [Kind, RegExp, ((text: string, before: string) => boolean)?][] = [
  ["resident", /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\s?[-–]?\s?[1-8]\d{6}(?!\d)/g],
  ["license", /(?<![\d-])\d{2}-\d{2}-\d{6}-\d{2}(?![\d-])/g],
  ["card", /(?<![\d-])\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}(?![\d-])/g, (text) => cardIsValid(digitsOf(text))],
  ["phone", /(?<![\d-])(?:\+82[-. ]?|\(?0)(?:1[016-9]|2|[3-6][1-5]|70|50\d?)\)?[-. ]{0,2}\d{3,4}[-. ]\d{4}(?![\d-])|(?<!\d)01[016-9]\d{7,8}(?!\d)/g],
  ["email", /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}/g],
  ["passport", /(?<![A-Za-z\d])[MSRODG](?:\d{8}|\d{3}[A-Z]\d{4})(?![A-Za-z\d])/g],
  ["business", /(?<![\d-])\d{3}-\d{2}-\d{5}(?![\d-])/g, (_, before) => !/(?:계좌|은행|입금)\D{0,8}$/.test(before)],
  // Account numbers have no fixed form, so a word near them has to say what they are.
  ["account", /(?<![\d-])\d{2,6}(?:-\d{1,8}){1,4}(?![\d-])|(?<!\d)\d{10,14}(?!\d)/g, (text, before) => { const size = digitsOf(text).length; return size >= 10 && size <= 16 && /계좌|은행|입금|예금|농협|수협|신협|카카오뱅크|토스|account/i.test(before); }],
];

/** Finds personal data in text, each different piece once. */
export function findPersonal(text: string): Found[] {
  const found = new Map<string, Found>();
  let rest = text;
  for (const [kind, pattern, check] of PATTERNS) {
    rest = rest.replace(pattern, (piece: string, ...more: unknown[]) => {
      const at = more.find((one) => typeof one === "number") as number;
      if (check && !check(piece, rest.slice(Math.max(0, at - 40), at))) return piece;
      const one = found.get(piece);
      if (one) one.count++;
      else found.set(piece, { kind, text: piece, count: 1 });
      return "\n".repeat(piece.length);
    });
  }
  return [...found.values()];
}

/** Covers a piece of personal data. It keeps its length, so that lines and tables stay as they are. */
export function cover({ kind, text }: { kind: Kind; text: string }, all: boolean): string {
  if (all) return text.replace(/[^\s\-–.@()+]/g, "*");
  if (kind === "email") return text.replace(/^(..?)([^@]*)/, (_, first: string, rest: string) => first + "*".repeat(rest.length));
  const total = digitsOf(text).length;
  const keep = ({ resident: [7, 0], card: [4, 4], phone: [total - 8, 4], passport: [4, 0], license: [4, 0], account: [3, 2], business: [3, 0] } as Record<string, [number, number]>)[kind];
  let seen = 0;
  return text.replace(/\d/g, (digit) => { const at = seen++; return at < Math.max(2, keep[0]) || at >= total - keep[1] ? digit : "*"; });
}
