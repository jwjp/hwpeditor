export type Lang = "ko" | "en";
export const lang: Lang = document.documentElement.lang === "en" ? "en" : "ko";

/** Both texts stand next to each other where they are used, so none can be forgotten. */
export const L = (ko: string, en: string): string => (lang === "ko" ? ko : en);
