export type Lang = "ko" | "en";
export const lang: Lang = document.documentElement.lang === "en" ? "en" : "ko";

/** Both texts stand next to each other where they are used, so none can be forgotten. */
export const L = (ko: string, en: string): string => (lang === "ko" ? ko : en);

/** Adds the particle that fits the last syllable: `josa("관계자", "으로", "로")` */
export function josa(word: string, closed: string, open: string): string {
  const code = (word.codePointAt(word.length - 1) ?? 0) - 0xac00;
  const end = code >= 0 && code < 11172 ? code % 28 : -1;
  return `‘${word}’${end < 0 ? `${closed}(${open})` : end === 0 || (open === "로" && end === 8) ? open : closed}`;
}
