import init, { HwpDocument } from "@rhwp/core";
import { isDesktop } from "../io/desktop.ts";
import wasmUrl from "@rhwp/core/rhwp_bg.wasm?url";

const context = document.createElement("canvas").getContext("2d")!;
let lastFont = "";
(globalThis as Record<string, unknown>).measureTextWidth = (font: string, text: string) => {
  if (font !== lastFont) {
    context.font = font;
    lastFont = font;
  }
  return context.measureText(text).width;
};

/**
 * The engine is too large for the browser's ordinary cache, which can even break the download when it
 * is full, as in private windows. So it is kept separately, which also makes it work offline.
 */
async function fetchEngine(): Promise<Response> {
  // The desktop app has it on the disk already.
  if (isDesktop) return fetch(wasmUrl);
  const cache = await globalThis.caches?.open("hanpen-engine").catch(() => undefined);
  const kept = await cache?.match(wasmUrl);
  if (kept) return kept;
  const response = await fetch(wasmUrl, { cache: "no-store" });
  if (response.ok && cache) {
    void cache.put(wasmUrl, response.clone())
      .then(async () => { for (const old of await cache.keys()) if (!old.url.endsWith(wasmUrl)) await cache.delete(old); })
      .catch(() => {});
  }
  return response;
}

let ready: Promise<void> | undefined;

/** Downloads and starts the engine once. `progress` goes from 0 to 1. */
export function startEngine(progress: (part: number) => void = () => {}): Promise<void> {
  ready ??= (async () => {
    const response = await fetchEngine();
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    let read = 0;
    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          read += chunk.length;
          progress(Math.min(1, read / __WASM_SIZE__));
          controller.enqueue(chunk);
        },
      }),
    );
    await init({ module_or_path: new Response(counted, { headers: { "content-type": "application/wasm" } }) });
  })();
  ready.catch(() => (ready = undefined));
  return ready;
}

export { HwpDocument };
