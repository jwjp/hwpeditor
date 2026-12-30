import { L } from "../i18n.ts";
import { h } from "../util.ts";
import { icon, isIcon, type IconName } from "./icons.ts";

/** What gets the keyboard back after a popover or dialog closes. */
export const home = { focus: () => {} };

export function toast(text: string, options: { kind?: "error"; action?: [string, () => void]; time?: number } = {}) {
  let holder = document.querySelector<HTMLElement>(".toasts");
  if (!holder) document.body.append((holder = h("div", { class: "toasts", role: "status" })));
  const close = () => element.remove();
  const element = h("div", { class: `toast ${options.kind ?? ""}` }, h("span", {}, text),
    options.action && h("button", { class: "text", onclick: () => { close(); options.action![1](); } }, options.action[0]),
    h("button", { class: "round", "aria-label": L("닫기", "Close"), onclick: close }, icon("close", 14)));
  // The same words again take the place of the old ones.
  for (const old of [...holder.children]) if (old.firstElementChild?.textContent === text) old.remove();
  holder.append(element);
  while (holder.childElementCount > 3) holder.firstElementChild!.remove();
  setTimeout(close, options.time ?? (options.kind === "error" ? 9000 : 4500));
}

let popover: { element: HTMLElement; anchor: Element | null; close: () => void } | null = null;
export const closePopover = () => popover?.close();

/** Shows something next to a button or at a point, and hides it on the next press elsewhere. */
export function openPopover(at: Element | { x: number; y: number }, content: HTMLElement, options: { name?: string; onclose?: () => void; side?: boolean } = {}) {
  const anchor = at instanceof Element ? at : null;
  if (anchor && popover?.anchor === anchor) return closePopover();
  closePopover();
  const element = h("div", { class: `popover ${options.name ?? ""}` }, content);
  document.body.append(element);
  const box = anchor ? anchor.getBoundingClientRect() : { left: (at as { x: number }).x, right: (at as { x: number }).x, top: (at as { y: number }).y, bottom: (at as { y: number }).y };
  const { offsetWidth: width, offsetHeight: height } = element;
  let left = options.side ? box.right + 4 : box.left;
  let top = options.side ? box.top : box.bottom + 6;
  if (left + width > innerWidth - 8) left = Math.max(8, innerWidth - width - 8);
  if (top + height > innerHeight - 8) top = box.top - height - 6 > 8 && !options.side ? box.top - height - 6 : Math.max(8, innerHeight - height - 8);
  Object.assign(element.style, { left: `${left}px`, top: `${top}px` });
  anchor?.setAttribute("aria-expanded", "true");
  const onDown = (event: Event) => {
    if (!element.contains(event.target as Node) && !anchor?.contains(event.target as Node)) close();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
    home.focus();
  };
  const close = () => {
    if (popover?.element !== element) return;
    popover = null;
    element.remove();
    anchor?.setAttribute("aria-expanded", "false");
    removeEventListener("pointerdown", onDown, true);
    removeEventListener("keydown", onKey, true);
    options.onclose?.();
  };
  addEventListener("pointerdown", onDown, true);
  addEventListener("keydown", onKey, true);
  popover = { element, anchor, close };
}

export interface MenuItem { label: string; icon?: IconName; keys?: string; run?: () => void; checked?: boolean; disabled?: boolean; danger?: boolean; items?: () => MenuEntry[]; font?: string; hint?: string }
export type MenuEntry = MenuItem | "-";

export function menuList(entries: MenuEntry[], done = closePopover): HTMLElement {
  const list = h("div", { class: "menu", role: "menu" });
  for (const entry of entries) {
    if (entry === "-") {
      if (list.lastElementChild?.tagName === "BUTTON") list.append(h("hr"));
      continue;
    }
    const sub = entry.items;
    const button = h("button", { role: "menuitem", tabIndex: -1, disabled: entry.disabled, class: `${entry.danger ? "danger" : ""}`, "aria-checked": entry.checked === undefined ? undefined : String(entry.checked), "aria-haspopup": sub ? "menu" : undefined, onclick: () => {
      if (sub) return showSub(button);
      done();
      home.focus();
      entry.run?.();
    } },
    h("span", { class: "lead" }, entry.checked ? icon("check", 16) : entry.icon ? icon(entry.icon, 18) : null),
    h("span", { class: "label", style: entry.font ? { fontFamily: `"${entry.font}"` } : {} }, entry.label, entry.hint && h("small", {}, entry.hint)),
    entry.keys && h("kbd", {}, entry.keys), sub && icon("down", 14));
    if (sub) button.classList.add("has-sub");
    const showSub = (from: HTMLElement) => {
      list.querySelector(".submenu")?.remove();
      const inner = menuList(sub!(), done);
      const holder = h("div", { class: "submenu popover" }, inner);
      list.append(holder);
      const box = from.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = holder;
      holder.style.left = `${box.right + width > innerWidth ? Math.max(4, box.left - width) : box.right - 2}px`;
      holder.style.top = `${Math.max(8, Math.min(box.top - 6, innerHeight - height - 8))}px`;
    };
    button.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      button.focus({ preventScroll: true });
      if (sub) showSub(button);
      else if (button.parentElement === list) list.querySelector(".submenu")?.remove();
    });
    list.append(button);
  }
  list.addEventListener("keydown", (event) => {
    const buttons = [...list.querySelectorAll<HTMLElement>(":scope > button:not(:disabled)")];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step) buttons[(at + step + buttons.length) % buttons.length]?.focus();
    else if (event.key === "ArrowRight" && buttons[at]?.classList.contains("has-sub")) {
      buttons[at].click();
      list.querySelector<HTMLElement>(".submenu button")?.focus();
    } else if (event.key === "ArrowLeft" && list.parentElement?.classList.contains("submenu")) {
      const owner = list.parentElement.parentElement;
      list.parentElement.remove();
      owner?.querySelector<HTMLElement>(".has-sub:focus, .has-sub")?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  });
  return list;
}

export function openMenu(at: Element | { x: number; y: number }, entries: MenuEntry[]) {
  const list = menuList(entries);
  openPopover(at, list, { name: "menus" });
  if (list.isConnected) list.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
}

interface DialogOptions<T> { title: string; body: HTMLElement; ok?: string | null; cancel?: string | null; danger?: boolean; wide?: boolean; full?: boolean; read?: () => T | undefined; extra?: Node }

/** Resolves to what `read` returns, or undefined when cancelled. `read` keeps the dialog open by returning undefined. */
export function dialog<T = true>({ title, body, ok = L("확인", "OK"), cancel = L("취소", "Cancel"), danger, wide, full, read, extra }: DialogOptions<T>): Promise<T | undefined> {
  closePopover();
  return new Promise((resolve) => {
    let result: T | undefined;
    const element = h("dialog", { class: `dialog ${full ? "wide full" : wide ? "wide" : ""}`, "aria-label": title });
    const form = h("form", { method: "dialog", onsubmit: (event: SubmitEvent) => {
      event.preventDefault();
      result = read ? read() : (true as T);
      if (result !== undefined) element.close();
    } },
    h("header", {}, h("h2", {}, title), h("button", { type: "button", class: "round", "aria-label": L("닫기", "Close"), onclick: () => element.close() }, icon("close", 16))),
    body,
    h("footer", {}, extra ?? null, h("span", { class: "grow" }), cancel && h("button", { type: "button", class: "button", onclick: () => element.close() }, cancel), ok && h("button", { class: `button ${danger ? "danger" : "primary"}` }, ok)));
    element.append(form);
    element.addEventListener("close", () => {
      element.remove();
      home.focus();
      resolve(result);
    });
    element.addEventListener("pointerdown", (event) => { if (event.target === element) element.close(); });
    element.addEventListener("keydown", (event) => event.stopPropagation());
    document.body.append(element);
    element.showModal();
    element.querySelector<HTMLElement>("[autofocus], input:not([type=checkbox]), textarea, select")?.focus();
  });
}
export const confirm = (title: string, text: string, ok: string, danger = false) => dialog({ title, body: h("p", {}, text), ok, danger });

export const field = (label: string, control: HTMLElement, hint = "") => h("label", { class: "field" }, h("span", {}, label), control, hint && h("small", {}, hint));
export const textInput = (value = "", props: Record<string, unknown> = {}) => h("input", { type: "text", value, ...props });
export function numberInput(value: number, props: { min?: number; max?: number; step?: number; unit?: string; label?: string; onchange?: (value: number) => void } = {}) {
  const { unit, label, onchange, ...rest } = props;
  const input = h("input", { type: "number", defaultValue: String(Math.round(value * 100) / 100), step: rest.step ?? "any", min: rest.min, max: rest.max, "aria-label": label, onchange: () => {
    if (input.value !== "" && input.checkValidity()) onchange?.(input.valueAsNumber);
  } });
  const element = h("span", { class: "number" }, input, unit && h("i", {}, unit));
  return Object.assign(element, { input, get number() { return input.valueAsNumber; } });
}
export function choice<T extends string | number>(value: T, options: [T, string][], onchange?: (value: T) => void, label?: string) {
  const select = h("select", { "aria-label": label, onchange: () => onchange?.(options[select.selectedIndex][0]) }, ...options.map(([key, text]) => h("option", { value: String(key), selected: key === value }, text)));
  return Object.assign(select, { get chosen() { return options[select.selectedIndex]?.[0]; } });
}
export function check(label: string, checked: boolean, onchange?: (checked: boolean) => void) {
  const input = h("input", { type: "checkbox", checked, onchange: () => onchange?.(input.checked) });
  return Object.assign(h("label", { class: "check" }, input, h("span", {}, label)), { input });
}
/** A row of buttons of which one or none is chosen. */
export function segments<T>(value: T | undefined, options: [T, IconName | string, string][], onchange: (value: T) => void) {
  return h("div", { class: "segments", role: "group" }, ...options.map(([key, face, label]) => h("button", { type: "button", title: label, "aria-label": label, "aria-pressed": String(key === value), onclick: () => onchange(key) }, isIcon(face) ? icon(face, 18) : face)));
}

const COLORS = [
  "#000000", "#3f4756", "#717c8d", "#a9b2bf", "#d5dae1", "#eceff3", "#ffffff",
  "#8f1d1d", "#d3392b", "#e87722", "#eab308", "#3f9142", "#0f8a8a", "#2443a8",
  "#6b7fd7", "#6d3fc0", "#c13584", "#7a4a26", "#f6c9c4", "#fbdcc0", "#fdf0b3",
  "#cfe8cf", "#c5e6e6", "#cfd8f6", "#e0d4f5", "#f5cfe2", "#e6d8cb", "#f4f1ea",
];
let recent: string[] = [];
export function colorPicker(value: string | undefined, none: string | null, pick: (color: string | null) => void): HTMLElement {
  const use = (color: string | null) => {
    if (color) recent = [color, ...recent.filter((one) => one !== color)].slice(0, 7);
    closePopover();
    home.focus();
    pick(color);
  };
  const swatch = (color: string) => h("button", { type: "button", class: "swatch", title: color, "aria-label": color, "aria-pressed": String(color === value?.toLowerCase()), style: { background: color }, onclick: () => use(color) });
  const custom = h("input", { type: "color", value: /^#[\da-f]{6}$/i.test(value ?? "") ? value : "#2443a8", onchange: () => use(custom.value) });
  return h("div", { class: "colors" },
    none && h("button", { type: "button", class: "none", onclick: () => use(null) }, none),
    h("div", { class: "swatches" }, ...COLORS.map(swatch)),
    recent.length > 0 && h("div", { class: "swatches recent" }, ...recent.map(swatch)),
    h("div", { class: "row" }, h("label", { class: "custom" }, custom, L("다른 색", "More colors")),
      window.EyeDropper && h("button", { type: "button", class: "none", onclick: () => void new window.EyeDropper!().open().then(({ sRGBHex }) => use(sRGBHex)).catch(() => {}) }, L("화면에서 고르기", "Pick from screen"))));
}
export function colorButton(value: string | undefined, label: string, none: string | null, pick: (color: string | null) => void) {
  const button = h("button", { type: "button", class: "color-button", title: label, "aria-label": label, onclick: () => openPopover(button, colorPicker(value, none, pick)) }, h("i", { class: value ? "" : "empty", style: { background: value ?? "none" } }), icon("down", 12));
  return button;
}
