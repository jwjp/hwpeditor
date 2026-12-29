import type { Editor } from "../editor/editor.ts";
import type { PageView } from "../editor/view.ts";
import { L } from "../i18n.ts";
import { HU_PER_PX, h } from "../util.ts";

const MM = 96 / 25.4;

/** Millimetres above the page, with the margins of the paragraph to drag. */
export class Ruler {
  readonly element = h("div", { class: "ruler", "aria-hidden": "true" });
  private canvas = h("canvas", {});
  private handles = { first: h("i", { class: "first", title: L("첫 줄", "First line") }), left: h("i", { class: "left", title: L("왼쪽 여백", "Left margin") }), right: h("i", { class: "right", title: L("오른쪽 여백", "Right margin") }) };
  private editor: Editor;
  private view: PageView;
  private frame = 0;
  constructor(editor: Editor, view: PageView) {
    this.editor = editor;
    this.view = view;
    this.element.append(this.canvas, ...Object.values(this.handles));
    editor.on("selection", () => this.draw());
    view.scroller.addEventListener("scroll", () => this.draw(), { passive: true });
    new ResizeObserver(() => this.draw()).observe(this.element);
    document.fonts.ready.then(() => this.draw());
    for (const [kind, handle] of Object.entries(this.handles)) handle.addEventListener("pointerdown", (event) => this.drag(event, kind as "first" | "left" | "right"));
  }
  draw() { this.frame ||= requestAnimationFrame(() => { this.frame = 0; if (this.editor.ready) this.paint(); }); }

  private frameOf() {
    const { doc, ctx } = this.editor;
    const index = Math.min(this.editor.caretRect?.pageIndex ?? this.view.page, doc.pageCount - 1);
    const page = doc.pages()[index];
    let from = page.bodyLeft, to = page.bodyRight;
    const table = ctx.t === "cell" ? doc.tableAt(ctx) : null;
    const cell = table && doc.cells(table).find(({ cellIdx }) => cellIdx === table.cell);
    if (cell) { from = cell.x + 1.8 * MM; to = cell.x + cell.w - 1.8 * MM; }
    else if (page.columns && page.columns.length > 1) {
      const x = this.editor.caretRect?.x ?? from;
      const column = [...page.columns].reverse().find((one) => one.x <= x + 1) ?? page.columns[0];
      from = column.x; to = column.x + column.width;
    }
    return { page, from, to };
  }
  private paint() {
    const { width, height } = this.element.getBoundingClientRect();
    if (!width) return;
    const { page, from, to } = this.frameOf();
    const { zoom } = this.view;
    const element = this.view.scroller.querySelector<HTMLElement>(".page");
    if (!element) return;
    const origin = element.getBoundingClientRect().left - this.element.getBoundingClientRect().left;
    const ratio = devicePixelRatio;
    this.canvas.width = width * ratio;
    this.canvas.height = height * ratio;
    const pen = this.canvas.getContext("2d")!;
    const style = getComputedStyle(this.element);
    pen.scale(ratio, ratio);
    pen.fillStyle = style.getPropertyValue("--ruler-page");
    pen.fillRect(origin, 5, page.width * zoom, height - 10);
    pen.fillStyle = style.getPropertyValue("--ruler-text");
    pen.fillRect(origin + from * zoom, 5, (to - from) * zoom, height - 10);
    pen.fillStyle = pen.strokeStyle = style.getPropertyValue("--ruler-ink");
    pen.font = `10px ${style.fontFamily}`;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    const step = zoom < 0.6 ? 20 : 10;
    pen.beginPath();
    for (let mm = Math.ceil(-from / MM / 5) * 5; mm <= (page.width - from) / MM; mm += 5) {
      const x = Math.round(origin + (from + mm * MM) * zoom) + 0.5;
      if (mm % step === 0) { if (mm) pen.fillText(String(Math.abs(mm)), x, height / 2 + 0.5); } else { pen.moveTo(x, height / 2 - 2); pen.lineTo(x, height / 2 + 2); }
    }
    pen.stroke();
    const props = this.editor.paraProps;
    const px = (raw?: number) => (raw ?? 0) / 2 / HU_PER_PX;
    const left = from + px(props.marginLeftRaw);
    this.handles.left.style.left = `${origin + left * zoom}px`;
    this.handles.first.style.left = `${origin + (left + px(props.indentRaw)) * zoom}px`;
    this.handles.right.style.left = `${origin + (to - px(props.marginRightRaw)) * zoom}px`;
  }
  private drag(event: PointerEvent, kind: "first" | "left" | "right") {
    event.preventDefault();
    const handle = this.handles[kind];
    const props = this.editor.paraProps;
    const from = event.clientX;
    const old = parseFloat(handle.style.left);
    handle.setPointerCapture(event.pointerId);
    let raw = 0;
    const move = (next: PointerEvent) => {
      const delta = next.clientX - from;
      raw = Math.round((delta / this.view.zoom) * HU_PER_PX * 2 / 200) * 200;
      handle.style.left = `${old + (raw / 2 / HU_PER_PX) * this.view.zoom}px`;
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", () => {
      handle.removeEventListener("pointermove", move);
      if (raw) this.editor.formatParas(kind === "first" ? { indent: (props.indentRaw ?? 0) + raw } : kind === "left" ? { marginLeft: Math.max(0, (props.marginLeftRaw ?? 0) + raw) } : { marginRight: Math.max(0, (props.marginRightRaw ?? 0) - raw) });
      this.view.focus();
    }, { once: true });
  }
}
