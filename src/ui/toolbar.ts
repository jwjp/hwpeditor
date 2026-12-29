import type { Editor } from "../editor/editor.ts";
import { standIn, supplyFonts } from "../editor/fonts.ts";
import { L } from "../i18n.ts";
import { clamp, h } from "../util.ts";
import type { Commands } from "./commands.ts";
import { editEquation, symbolPicker, tablePicker } from "./dialogs.ts";
import { icon, type IconName } from "./icons.ts";
import { closePopover, colorPicker, home, menuList, openMenu, openPopover, type MenuEntry } from "./kit.ts";

const FONTS = ["함초롬바탕", "함초롬돋움", "맑은 고딕", "바탕", "돋움", "굴림", "궁서", "나눔고딕", "나눔명조", "고운바탕", "고운돋움", "Noto Sans KR", "Noto Serif KR", "HY헤드라인M", "주아", "Arial", "Times New Roman"];
const SIZES = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 40, 48, 60, 72];
let installed: string[] | null = null;

export class Toolbar {
  readonly element = h("div", { class: "toolbar", role: "toolbar", "aria-label": L("서식 도구", "Formatting") });
  private editor: Editor;
  private commands: Commands;
  private buttons = new Map<string, HTMLButtonElement>();
  private style = this.wide("style", L("스타일", "Style"), () => this.styles());
  private font = this.wide("font", L("글꼴", "Font"), () => this.fonts());
  private size = h("input", { type: "text", inputMode: "decimal", class: "size", "aria-label": L("글자 크기", "Font size"), onfocus: () => this.size.select(), onkeydown: (event: KeyboardEvent) => {
    // Without this, the key would also break the line in the document.
    if (event.key === "Enter") { event.preventDefault(); this.setSize(); home.focus(); }
    if (event.key === "Escape") { this.update(); home.focus(); }
    const step = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
    if (step) { event.preventDefault(); this.size.value = String(clamp((parseFloat(this.size.value) || 10) + step, 1, 400)); this.setSize(); }
  }, onchange: () => this.setSize() });
  private color = "#d3392b";
  private shade = "#fdf0b3";

  constructor(editor: Editor, commands: Commands) {
    this.editor = editor;
    this.commands = commands;
    const sizes = h("button", { type: "button", class: "arrow", "aria-label": L("글자 크기 고르기", "Choose a size"), onclick: () => openMenu(sizes, SIZES.map((size) => ({ label: String(size), checked: size * 100 === editor.charProps.fontSize, run: () => editor.formatChars({ fontSize: size * 100 }) }))) }, icon("down", 12));
    const align = this.drop("justify", L("정렬", "Alignment"), () => ["justify", "left", "center", "right", "distribute"].map((id) => commands.entry(id)));
    align.dataset.align = "";
    this.element.append(
      this.group(this.button("undo"), this.button("redo"), this.button("paint")),
      this.group(this.style),
      this.group(this.font, h("span", { class: "size-box" }, this.size, sizes)),
      this.group(this.button("bold"), this.button("italic"), this.button("underline"), this.button("strike"), this.paint("color", L("글자 색", "Text color"), null), this.paint("highlight", L("형광펜", "Highlight"), L("없음", "None"))),
      this.group(align, this.button("bullets"), this.button("numbers"), this.button("outdent"), this.button("indent"), this.drop("spacing", L("줄 간격", "Line spacing"), () => [100, 130, 160, 180, 200, 250, 300].map((lineSpacing): MenuEntry => ({ label: `${lineSpacing}%`, checked: editor.paraProps.lineSpacingType === "Percent" && editor.paraProps.lineSpacing === lineSpacing, run: () => editor.formatParas({ lineSpacingType: "Percent", lineSpacing }) })))),
      this.group(this.pop("table", L("표 넣기", "Insert table"), () => tablePicker(editor)), this.button("insert-image"), this.drop("shape", L("도형, 글상자", "Shapes and text box"), () => ["insert-textbox", "insert-rectangle", "insert-roundrect", "insert-ellipse", "insert-line", "insert-arrow"].map((id) => commands.entry(id))),
        this.button("link"), this.button("equation", () => void editEquation(editor, null)), this.pop("symbol", L("문자표", "Symbols"), () => symbolPicker(editor)), this.button("footnote"), this.button("memo")),
    );
    // One stop in the tab order; the arrow keys move between the tools.
    this.element.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step || event.target instanceof HTMLInputElement) return;
      const items = [...this.element.querySelectorAll<HTMLElement>("button:not(:disabled), input")];
      items[(items.indexOf(event.target as HTMLElement) + step + items.length) % items.length]?.focus();
      event.preventDefault();
    });
  }

  private group(...items: HTMLElement[]) { return h("div", { class: "tools", role: "group" }, ...items); }
  private button(id: string, run?: () => void) {
    const command = this.commands.get(id);
    const button = h("button", { type: "button", class: "tool", title: command.label + (command.keys ? ` (${this.commands.entry(id) !== "-" ? (this.commands.entry(id) as { keys?: string }).keys : ""})` : ""), "aria-label": command.label, onclick: () => { (run ?? command.run)(); if (!document.querySelector("dialog[open]") && id !== "insert-image") home.focus(); } }, icon(command.icon!));
    this.buttons.set(id, button);
    return button;
  }
  private pop(face: IconName, label: string, content: () => HTMLElement) {
    const button = h("button", { type: "button", class: "tool", title: label, "aria-label": label, "aria-haspopup": "dialog", onclick: () => openPopover(button, content()) }, icon(face), icon("down", 10));
    return button;
  }
  private drop(face: IconName, label: string, entries: () => MenuEntry[]) {
    const button = h("button", { type: "button", class: "tool", title: label, "aria-label": label, "aria-haspopup": "menu", onclick: () => openMenu(button, entries()) }, icon(face), icon("down", 10));
    return button;
  }
  private wide(name: string, label: string, content: () => HTMLElement) {
    const button = h("button", { type: "button", class: `wide-tool ${name}`, title: label, "aria-label": label, "aria-haspopup": "dialog", onclick: () => openPopover(button, content(), { name }) }, h("span", {}), icon("down", 12));
    return button;
  }
  /** A button that repeats the last color, with a second one to choose another. */
  private paint(kind: "color" | "highlight", label: string, none: string | null) {
    const bar = h("i", { style: { background: kind === "color" ? this.color : this.shade } });
    const apply = (color: string | null) => this.editor.formatChars(kind === "color" ? { textColor: color ?? "#000000" } : { shadeColor: color ?? "#ffffff" });
    const more = h("button", { type: "button", class: "arrow", "aria-label": L(`${label} 고르기`, `Choose ${label.toLowerCase()}`), onclick: () => openPopover(more, colorPicker(undefined, none, (color) => {
      if (color) { bar.style.background = color; if (kind === "color") this.color = color; else this.shade = color; }
      apply(color);
    })) }, icon("down", 10));
    return h("span", { class: "paint" }, h("button", { type: "button", class: "tool", title: label, "aria-label": label, onclick: () => { apply(kind === "color" ? this.color : this.shade); home.focus(); } }, icon(kind), bar), more);
  }

  private setSize() {
    const size = Math.round(parseFloat(this.size.value) * 100);
    if (size >= 100 && size <= 40000 && size !== this.editor.charProps.fontSize) this.editor.formatChars({ fontSize: size });
    else this.update();
  }
  private styles() {
    const { ctx, p } = this.editor.caret;
    const now = this.editor.doc.styleAt(ctx, p);
    return menuList(this.editor.doc.styles().filter(({ type }) => type === 0).map((style) => ({ label: L(style.name, style.englishName || style.name), checked: style.id === now, run: () => this.editor.applyStyle(style.id) })));
  }
  private fonts(): HTMLElement {
    const { doc } = this.editor;
    const { fontsUsed = [] } = JSON.parse(doc.raw.getDocumentInfo()) as { fontsUsed?: string[] };
    const pick = (fontName: string) => {
      void supplyFonts([fontName]).catch(() => {});
      this.editor.formatChars({ fontName });
    };
    const list = h("div", { class: "font-list" });
    const show = (filter: string) => {
      const wanted = (font: string) => font.toLowerCase().includes(filter.toLowerCase());
      const used = [...new Set(fontsUsed)].filter(wanted), others = [...FONTS, ...(installed ?? [])].filter((font, at, all) => wanted(font) && !used.includes(font) && all.indexOf(font) === at);
      const row = (font: string) => ({ label: font, font, checked: font === this.editor.charProps.fontFamily, run: () => pick(font) });
      list.replaceChildren(...(used.length ? [h("h4", {}, L("이 문서의 글꼴", "In this document")), menuList(used.map(row))] : []), ...(others.length ? [h("h4", {}, L("글꼴", "Fonts")), menuList(others.map(row))] : []));
      void supplyFonts([...used, ...FONTS]).catch(() => {});
    };
    const search = h("input", { type: "search", placeholder: L("글꼴 찾기", "Find a font"), "aria-label": L("글꼴 찾기", "Find a font"), oninput: () => show(search.value), onkeydown: (event: KeyboardEvent) => {
      if (event.key === "ArrowDown") { event.preventDefault(); list.querySelector("button")?.focus(); }
      if (event.key === "Enter") list.querySelector("button")?.click();
    } });
    show("");
    setTimeout(() => search.focus());
    return h("div", { class: "fonts" }, search, list, window.queryLocalFonts && !installed && h("button", { type: "button", class: "text", onclick: async (event: Event) => {
      const button = event.currentTarget as HTMLElement;
      try {
        installed = [...new Set((await window.queryLocalFonts!()).map(({ family }) => family))];
        button.remove();
        show(search.value);
      } catch { closePopover(); }
    } }, L("이 컴퓨터의 글꼴도 보기", "Show fonts on this computer")));
  }

  update() {
    const { editor, commands } = this;
    if (!editor.ready) return;
    for (const [id, button] of this.buttons) {
      const { on, off } = commands.get(id);
      if (on) button.setAttribute("aria-pressed", String(commands.state(on)));
      button.disabled = commands.state(off);
    }
    const { fontFamily = "", fontSize = 1000 } = editor.charProps;
    const label = this.font.querySelector("span")!;
    label.textContent = fontFamily;
    label.style.fontFamily = `"${fontFamily}", "${standIn(fontFamily)}"`;
    if (document.activeElement !== this.size) this.size.value = String(fontSize / 100);
    const { ctx, p } = editor.caret;
    let style = "";
    try { const id = editor.doc.styleAt(ctx, p); const found = editor.doc.styles().find((one) => one.id === id); style = found ? L(found.name, found.englishName || found.name) : ""; } catch { /* Notes have no style. */ }
    this.style.querySelector("span")!.textContent = style || L("스타일", "Style");
    const align = this.element.querySelector<HTMLElement>("[data-align]")!;
    const face = ({ justify: "justify", left: "left", center: "center", right: "right", distribute: "distribute", split: "distribute" } as Record<string, IconName>)[editor.paraProps.alignment ?? ""] ?? "justify";
    if (align.dataset.align !== face) { align.dataset.align = face; align.firstElementChild!.replaceWith(icon(face)); }
  }
}
