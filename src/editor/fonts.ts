type Piece = [file: string, weight: number, range: string];
let supply: Promise<Record<string, Piece[]>> | undefined;
const added = new Set<string>();

/** Open fonts that stand in for the ones in the document, if those are not installed. */
const RULES: [RegExp, string][] = [
  [/견고딕|헤드라인|HeadLine|Black Han/i, "Black Han Sans"],
  [/주아|Jua/i, "Jua"],
  [/고운\s*바탕|Gowun Batang/i, "Gowun Batang"],
  [/고운\s*돋움|Gowun Dodum/i, "Gowun Dodum"],
  [/나눔\s*명조|Nanum Myeongjo/i, "Nanum Myeongjo"],
  [/나눔|Nanum/i, "Nanum Gothic"],
  [/돋움|고딕|굴림|그래픽|Gothic|Dotum|Gulim|Sans|Arial|Helvetica|Calibri|Verdana|Tahoma/i, "Noto Sans KR"],
];
export const standIn = (family: string) => RULES.find(([pattern]) => pattern.test(family))?.[1] ?? "Noto Serif KR";

const LOCAL: Record<string, string[]> = {
  함초롬바탕: ["HCR Batang"], 함초롬돋움: ["HCR Dotum"], 바탕: ["Batang"], 돋움: ["Dotum"], 굴림: ["Gulim"], 궁서: ["Gungsuh"],
  "맑은 고딕": ["Malgun Gothic"], 나눔고딕: ["NanumGothic"], 나눔명조: ["NanumMyeongjo"],
};

/** Makes the fonts of a document available. The browser loads only the pieces that are drawn. */
export async function supplyFonts(families: Iterable<string>) {
  const wanted = [...new Set(families)].filter((family) => family && !added.has(family));
  if (!wanted.length) return;
  wanted.forEach((family) => added.add(family));
  supply ??= fetch(`${import.meta.env.BASE_URL}fonts/fonts.json`).then((response) => response.json());
  const fonts = await supply;
  for (const family of wanted) {
    const local = [family, ...(LOCAL[family] ?? [])].map((name) => `local("${name.replace(/["\\]/g, "")}")`).join(",");
    for (const [file, weight, unicodeRange] of fonts[standIn(family)] ?? []) {
      document.fonts.add(new FontFace(family, `${local},url("${import.meta.env.BASE_URL}fonts/${file}") format("woff2")`, { weight: String(weight), unicodeRange }));
    }
  }
}
