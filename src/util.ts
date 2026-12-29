export const HU_PER_PX = 75;
export const HU_PER_MM = 7200 / 25.4;
export const huToMm = (hu: number) => Math.round((hu / HU_PER_MM) * 100) / 100;
export const mmToHu = (mm: number) => Math.round(mm * HU_PER_MM);
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** The engine counts characters, not UTF-16 units. */
export const length = (text: string) => [...text].length;

type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Creates an element. `on…` props are listeners, `class` and `data-…`/`aria-…` are attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith("on") && typeof value === "function") element.addEventListener(name.slice(2), value as EventListener);
    else if (name === "style" && typeof value === "object") Object.assign(element.style, value);
    else if (name === "class" || name.includes("-") || name === "for" || name === "role" || name === "list") element.setAttribute(name === "for" ? "for" : name, String(value));
    else (element as unknown as Props)[name] = value;
  }
  element.append(...children.filter((child): child is Node | string => child !== null && child !== undefined && child !== false));
  return element;
}

export function debounce<A extends unknown[]>(wait: number, run: (...args: A) => void) {
  let timer = 0;
  return (...args: A) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => run(...args), wait);
  };
}

export const colorToHex = (bgr: number) =>
  `#${[bgr & 255, (bgr >> 8) & 255, (bgr >> 16) & 255].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
export const hexToColor = (hex: string) =>
  parseInt(hex.slice(1, 3), 16) | (parseInt(hex.slice(3, 5), 16) << 8) | (parseInt(hex.slice(5, 7), 16) << 16);

export function download(bytes: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
