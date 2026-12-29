import type { Doubt } from "./worker.ts";

let worker: Worker | undefined;
let count = 0;
const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
function ask<T>(what: { words: string[] } | { suggest: string }): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; result: never; error?: string }>) => {
      const one = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) one?.reject(new Error(data.error));
      else one?.resolve(data.result);
    };
    worker.onerror = (event) => {
      waiting.forEach(({ reject }) => reject(new Error(event.message || "worker")));
      waiting.clear();
      worker?.terminate();
      worker = undefined;
    };
  }
  const id = ++count;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.postMessage({ id, ...what });
  });
}
export const findDoubts = (words: string[]) => ask<Doubt[]>({ words });
export const suggest = (word: string) => ask<string[]>({ suggest: word });

const KEY = "hanpen-words";
export const ownWords = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]; } catch { return []; } };
export const setOwnWords = (words: string[]) => localStorage.setItem(KEY, JSON.stringify([...new Set(words)]));

/** Words of Hangul. What follows a number or a Latin word is left out, as in "API를". */
export const wordsOf = (text: string) => [...text.matchAll(/(?<![\p{L}\p{N}%℃㎡])[가-힣]{2,}(?![가-힣])/gu)].map(([word]) => word);
