import init, { HwpDocument } from "@rhwp/core";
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

let ready: Promise<void> | undefined;

/** Downloads and starts the engine once. `progress` goes from 0 to 1. */
export function startEngine(progress: (part: number) => void = () => {}): Promise<void> {
  ready ??= (async () => {
    const response = await fetch(wasmUrl);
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
