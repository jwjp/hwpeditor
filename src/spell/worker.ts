import { createHunspellFromStrings, type Hunspell } from "hunspell-wasm";
import { isCompound, ruleFor } from "./rules.ts";

export type Ask = { id: number; words: string[] } | { id: number; suggest: string };
export interface Doubt { word: string; sure: string | null }

const read = async (name: string) => {
  const response = await fetch(`${import.meta.env.BASE_URL}spell/${name}`);
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).text();
};
let checker: Promise<Hunspell> | undefined;
const start = () => (checker ??= Promise.all([read("ko.aff.bin"), read("ko.dic.bin")]).then(([rules, words]) => createHunspellFromStrings(rules, words)).catch((error) => { checker = undefined; throw error; }));

onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    const hunspell = await start();
    const known = new Map<string, boolean>();
    const knows = (word: string) => {
      if (!known.has(word)) known.set(word, hunspell.testSpelling(word));
      return known.get(word)!;
    };
    if ("suggest" in data) return postMessage({ id: data.id, result: hunspell.getSpellingSuggestions(data.suggest).filter((one) => one !== data.suggest).slice(0, 4) });
    const doubts = data.words.flatMap((word): Doubt[] => {
      const sure = ruleFor(word);
      return sure || !(knows(word) || isCompound(word, knows)) ? [{ word, sure }] : [];
    });
    postMessage({ id: data.id, result: doubts });
  } catch (error) { postMessage({ id: data.id, error: String((error as Error)?.message ?? error) }); }
};
