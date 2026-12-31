import { comparePlace, sameCtx, type Doc } from "../engine/doc.ts";
import type { Cell, CaretRect, ObjectRef, PageInfo, Pos, Rect, Step, TableRef } from "../engine/types.ts";
import { L } from "../i18n.ts";
import { HU_PER_PX, clamp, h } from "../util.ts";
import type { Editor } from "./editor.ts";
import { supplyFonts } from "./fonts.ts";

interface Page { info: PageInfo; element: HTMLElement; layer: HTMLElement; canvas: HTMLCanvasElement | null; drawn: string }
interface Point { page: number; x: number; y: number }
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

/** Shows the pages and turns pointer and keyboard input into calls of the editor. */
export class PageView {
  readonly scroller: HTMLElement;
  readonly input = h("textarea", { class: "ime", autocapitalize: "off", autocomplete: "off", spellcheck: false, "aria-label": L("문서 본문", "Document text"), rows: 1 });
  private holder = h("div", { class: "pages" });
  private caret = h("div", { class: "caret", hidden: true });
  private pages: Page[] = [];
  private fontStamp = 0;
  private frame = 0;
  private moved = false;
  zoom = 1;
  fit: "width" | "page" | null = null;
  /** Rectangles of search results, drawn below the selection. */
  marks: { rects: Rect[]; current: boolean }[] = [];
  onZoom = () => {};
  onPage = () => {};
  onContext: (event: MouseEvent) => void = () => {};
  onImage: (files: File[], at: Pos | null) => void = () => {};
  onOpenObject: (object: ObjectRef) => void = () => {};
  /** A footnote that belongs to a table was clicked. */
  onCellNote: (note: NonNullable<ReturnType<Doc["cellNote"]>>) => void = () => {};
  /** Extra keys, such as menu shortcuts. Returns true if the key was used. */
  onKey: (event: KeyboardEvent) => boolean = () => false;
  page = 0;
  private editor: Editor;

  constructor(editor: Editor) {
    this.editor = editor;
    this.scroller = h("div", { class: "scroller", tabIndex: -1 }, this.holder, this.input);
    editor.on("document", () => {
      this.supply();
      this.scroller.scrollTop = 0;
      this.pages.forEach((page) => page.element.remove());
      this.pages = [];
      this.marks = [];
      this.layout();
    });
    editor.on("content", () => this.layout());
    editor.on("selection", () => {
      this.moved = true;
      this.schedule();
    });
    this.scroller.addEventListener("scroll", () => this.schedule(), { passive: true });
    new ResizeObserver(() => (this.fit ? this.setFit(this.fit) : this.schedule())).observe(this.scroller);
    // Pieces of fonts arrive after the first drawing with them.
    document.fonts.addEventListener("loadingdone", () => {
      if (!editor.ready) return;
      this.fontStamp++;
      editor.doc.raw.clearRenderCaches();
      this.schedule();
    });
    this.listenToPointer();
    this.listenToKeys();
  }

  private supply() {
    const { fontsUsed = [] } = JSON.parse(this.editor.doc.raw.getDocumentInfo()) as { fontsUsed?: string[] };
    void supplyFonts(["함초롬바탕", "함초롬돋움", ...fontsUsed]).then(() => this.schedule()).catch(() => {});
  }

  // Pages

  private layout() {
    const infos = this.editor.doc.pages();
    while (this.pages.length > infos.length) this.pages.pop()!.element.remove();
    infos.forEach((info, index) => {
      let page = this.pages[index];
      if (!page) {
        const layer = h("div", { class: "layer" });
        const element = h("div", { class: "page", "data-page": index, role: "img", "aria-label": L(`${index + 1}쪽`, `Page ${index + 1}`) }, layer);
        page = this.pages[index] = { info, element, layer, canvas: null, drawn: "" };
        this.holder.append(element);
      }
      page.info = info;
      page.element.style.width = `${info.width * this.zoom}px`;
      page.element.style.height = `${info.height * this.zoom}px`;
    });
    this.page = clamp(this.page, 0, infos.length - 1);
    this.schedule();
  }

  schedule() { this.frame ||= requestAnimationFrame(() => this.update()); }

  private update() {
    this.frame = 0;
    if (!this.editor.ready || !this.pages.length) return;
    const top = this.scroller.scrollTop;
    const height = this.scroller.clientHeight;
    let current = this.page;
    let best = 0;
    this.pages.forEach((page, index) => {
      const from = page.element.offsetTop;
      const to = from + page.element.offsetHeight;
      const seen = Math.min(to, top + height) - Math.max(from, top);
      if (seen > best) [best, current] = [seen, index];
      if (seen > -height) this.draw(page, index);
      else if (page.canvas) {
        page.canvas.remove();
        page.canvas = null;
        page.drawn = "";
      }
    });
    if (current !== this.page) {
      this.page = current;
      this.onPage();
    }
    this.overlay();
  }

  /** Puts the picture on whole pixels of the screen. Anything between them blurs the text. */
  private align({ element, canvas }: Page, scale: number) {
    if (!canvas) return;
    const dots = devicePixelRatio;
    const box = element.getBoundingClientRect();
    const outer = this.scroller.getBoundingClientRect();
    const off = (at: number) => (Math.round(at * dots) - at * dots) / dots;
    const fits = Math.abs(scale - this.zoom * dots) < 1e-6;
    Object.assign(canvas.style, {
      left: `${off(box.left + this.scroller.scrollLeft)}px`, top: `${off(box.top - outer.top + this.scroller.scrollTop + outer.top)}px`,
      width: fits ? `${canvas.width / dots}px` : "", height: fits ? `${canvas.height / dots}px` : "",
    });
  }

  private draw(page: Page, index: number) {
    const { info } = page;
    // Very large bitmaps fail without a message in some browsers.
    const scale = Math.min(this.zoom * devicePixelRatio, Math.sqrt(24_000_000 / (info.width * info.height)));
    const key = `${this.editor.version}/${scale}/${this.fontStamp}`;
    if (page.drawn === key) return this.align(page, scale);
    const canvas = document.createElement("canvas");
    // Browsers draw sharper letters on a canvas that cannot be seen through.
    if (!("darkPaper" in document.documentElement.dataset)) canvas.getContext("2d", { alpha: false });
    try {
      this.editor.doc.raw.renderPageToCanvas(index, canvas, scale);
    } catch (error) {
      return this.editor.onError(error);
    }
    page.canvas?.remove();
    page.canvas = canvas;
    page.element.prepend(canvas);
    this.align(page, scale);
    const first = !page.drawn;
    page.drawn = key;
    // Pictures are decoded in the background and missing from the first drawing.
    if (first && this.editor.doc.objects(index).some(({ type }) => type === "image" || type === "ole" || type === "group" || type === "shape")) {
      for (const wait of [80, 400]) setTimeout(() => { if (page.drawn === key) { page.drawn += "*"; this.schedule(); } }, wait);
    }
  }
  redraw() {
    this.fontStamp++;
    this.schedule();
  }

  setZoom(zoom: number, keepFit = false) {
    if (!keepFit) this.fit = null;
    zoom = clamp(Math.round(zoom * 100) / 100, 0.25, 4);
    if (zoom === this.zoom) return this.schedule();
    const { scroller } = this;
    const middle = (scroller.scrollTop + scroller.clientHeight / 3) / Math.max(1, scroller.scrollHeight);
    this.zoom = zoom;
    if (this.editor.ready) this.layout();
    scroller.scrollTop = middle * scroller.scrollHeight - scroller.clientHeight / 3;
    this.onZoom();
  }
  setFit(fit: "width" | "page") {
    this.fit = fit;
    const info = this.pages[this.page]?.info;
    if (!info) return;
    const across = (this.scroller.clientWidth - 48) / info.width;
    this.setZoom(fit === "width" ? Math.min(across, 2) : Math.min(across, (this.scroller.clientHeight - 48) / info.height), true);
  }

  goToPage(index: number) {
    const page = this.pages[clamp(index, 0, this.pages.length - 1)];
    if (page) this.scroller.scrollTo({ top: page.element.offsetTop - 16 });
  }
  reveal(rect: CaretRect | null, calm = true) {
    const page = rect && this.pages[rect.pageIndex];
    if (!page) return;
    const y = page.element.offsetTop + rect.y * this.zoom;
    const x = page.element.offsetLeft + rect.x * this.zoom;
    const { scrollTop, clientHeight, scrollLeft, clientWidth } = this.scroller;
    const margin = calm ? 40 : clientHeight / 3;
    if (y < scrollTop + margin) this.scroller.scrollTop = y - (calm ? margin : clientHeight / 3);
    else if (y + rect.height * this.zoom > scrollTop + clientHeight - margin) this.scroller.scrollTop = y + rect.height * this.zoom - clientHeight + (calm ? margin : (clientHeight * 2) / 3);
    if (x < scrollLeft || x > scrollLeft + clientWidth) this.scroller.scrollLeft = x - clientWidth / 2;
  }

  // What is drawn over the pages

  private box(page: number, x: number, y: number, width: number, height: number, name: string, props: Record<string, unknown> = {}, ...children: Node[]) {
    const { zoom } = this;
    const element = h("div", { class: name, ...props, style: { left: `${x * zoom}px`, top: `${y * zoom}px`, width: `${width * zoom}px`, height: `${height * zoom}px` } }, ...children);
    this.pages[page]?.layer.append(element);
    return element;
  }

  private overlay() {
    const { editor } = this;
    for (const { layer } of this.pages) if (layer.childElementCount) layer.replaceChildren();
    for (const { rects, current } of this.marks) for (const rect of rects) this.box(rect.pageIndex, rect.x, rect.y, rect.width, rect.height, current ? "mark current" : "mark");

    const { ctx } = editor;
    if (ctx.t === "hf") {
      for (const [index, { info }] of this.pages.entries()) {
        if (info.sectionIndex !== ctx.sec || Math.abs(index - this.page) > 2) continue;
        const area = (info as unknown as Record<string, { x: number; y: number; width: number; height: number } | undefined>)[ctx.header ? "headerArea" : "footerArea"];
        if (area) this.box(index, area.x, area.y, area.width, area.height, "band", { "data-label": ctx.header ? L("머리말", "Header") : L("꼬리말", "Footer") });
      }
    }
    if (editor.block) {
      for (const cell of editor.doc.cellsIn(editor.block)) this.box(cell.pageIndex, cell.x, cell.y, cell.w, cell.h, "cell-selected");
    } else if (!editor.object && !editor.collapsed) {
      for (const rect of editor.doc.selectionRects(editor.range, editor.lastPage)) {
        if (Math.abs(rect.pageIndex - this.page) < 4) this.box(rect.pageIndex, rect.x, rect.y, Math.max(rect.width, 3), rect.height, "selected");
      }
    }
    if (!editor.block && !editor.object) this.fieldFrame();
    const table = editor.object ? null : editor.table;
    if (table) this.tableGuides(table);
    if (editor.object) this.objectFrame(editor.object);

    const rect = editor.block || editor.object ? null : editor.caretRect;
    this.caret.hidden = !rect || !editor.collapsed;
    if (rect) {
      const { zoom } = this;
      const layer = this.pages[rect.pageIndex]?.layer;
      Object.assign(this.caret.style, { left: `${rect.x * zoom}px`, top: `${rect.y * zoom}px`, height: `${rect.height * zoom}px` });
      Object.assign(this.input.style, { left: `${rect.x * zoom}px`, top: `${rect.y * zoom}px`, height: `${rect.height * zoom}px`, fontSize: `${rect.height * zoom * 0.8}px` });
      layer?.append(this.caret);
      // Moving the text field in the document would end an input method, so it stays in the scroller.
      const page = this.pages[rect.pageIndex]?.element;
      if (page) {
        this.input.style.left = `${page.offsetLeft + rect.x * zoom}px`;
        this.input.style.top = `${page.offsetTop + rect.y * zoom}px`;
      }
      if (this.moved && !this.dragging) this.reveal(rect);
      // Restarts the blinking, so that the caret is visible while it moves.
      if (this.moved) this.caret.getAnimations().forEach((animation) => (animation.currentTime = 0));
    }
    this.moved = false;
  }

  /** Marks where the form field at the caret begins and ends. */
  private fieldFrame() {
    const { editor } = this;
    try {
      const range = editor.doc.fieldAt(editor.caret);
      if (!range || !comparePlace(range.a, range.b)) return;
      const rects = editor.doc.selectionRects(range, editor.lastPage);
      rects.forEach((rect, index) => this.box(rect.pageIndex, rect.x, rect.y, rect.width, rect.height, `field-frame${index ? "" : " first"}${index === rects.length - 1 ? " last" : ""}`));
    } catch { /* Only a decoration. */ }
  }

  private tableGuides(table: TableRef) {
    const cells = this.editor.doc.cells(table);
    const first = cells[0];
    if (!first) return;
    const onPage = cells.filter(({ pageIndex }) => pageIndex === first.pageIndex);
    const x = Math.min(...onPage.map((cell) => cell.x));
    const y = Math.min(...onPage.map((cell) => cell.y));
    const { zoom } = this;
    const grip = h("button", { class: "table-grip", title: L("표 선택", "Select table"), "aria-label": L("표 선택", "Select table"), style: { left: `${x * zoom - 22}px`, top: `${y * zoom - 22}px` }, onpointerdown: (event: PointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      this.selectTable(table);
    } });
    this.pages[first.pageIndex]?.layer.append(grip);
  }
  selectTable(table: TableRef) {
    const ctl = table.path[table.path.length - 1].controlIndex;
    const outer = JSON.stringify(table.path.slice(0, -1));
    for (const index of this.near(this.page)) {
      const object = this.editor.doc.objects(index).find((one) => one.type === "table" && one.sec === table.sec && one.para === table.para && one.ctl === ctl && JSON.stringify(one.path) === outer);
      if (object) return this.editor.selectObject(object);
    }
  }
  private near(page: number) {
    return [page, page + 1, page - 1, page + 2, page - 2].filter((index) => index >= 0 && index < this.pages.length);
  }

  private objectFrame(object: ObjectRef) {
    // The object may have moved since it was selected.
    for (const index of this.near(object.page)) {
      const now = this.editor.doc.objects(index).find((one) => one.type === object.type && one.sec === object.sec && one.para === object.para && one.ctl === object.ctl && JSON.stringify(one.path) === JSON.stringify(object.path));
      if (now) { Object.assign(object, now); break; }
    }
    const frame = this.box(object.page, object.x, object.y, object.w, object.h, `frame ${object.type}`);
    if (object.type === "table") {
      frame.append(h("span", { class: "handle se", "data-handle": "se" }));
      return;
    }
    if (object.type === "equation") return;
    for (const handle of HANDLES) frame.append(h("span", { class: `handle ${handle}`, "data-handle": handle }));
    if (object.type !== "line") frame.append(h("span", { class: "handle rotate", "data-handle": "rotate" }));
  }

  // Pointer

  private dragging = false;

  private pointOf(event: MouseEvent, clampTo = false): Point | null {
    const target = clampTo ? null : (event.target as Element).closest?.(".page");
    let index = target ? Number((target as HTMLElement).dataset.page) : -1;
    if (index < 0) {
      // Outside the pages: the nearest one.
      let best = Infinity;
      this.pages.forEach(({ element }, at) => {
        const box = element.getBoundingClientRect();
        const distance = Math.max(box.top - event.clientY, event.clientY - box.bottom, 0);
        if (distance < best) [best, index] = [distance, at];
      });
    }
    const page = this.pages[index];
    if (!page) return null;
    const box = page.element.getBoundingClientRect();
    return { page: index, x: clamp((event.clientX - box.left) / this.zoom, 0, page.info.width), y: clamp((event.clientY - box.top) / this.zoom, 0, page.info.height) };
  }

  private cellNoteAt({ page, x, y }: Point) {
    const { doc } = this.editor;
    const hit = JSON.parse(doc.raw.hitTestInFootnote(page, x, y)) as { hit: boolean; footnoteIndex: number };
    if (!hit.hit) return null;
    const from = JSON.parse(doc.raw.getPageFootnoteInfo(page, hit.footnoteIndex)) as { sectionIdx: number; paraIdx: number; sourceType: string; notePath?: Step[]; noteControlIdx: number };
    return from.sourceType === "body" || !from.notePath?.length ? null : doc.cellNote(from.sectionIdx, from.paraIdx, from.notePath, from.noteControlIdx);
  }
  posAt({ page, x, y }: Point): Pos | null {
    const { doc, ctx } = this.editor;
    this.editor.lastPage = page;
    if (ctx.t === "hf") {
      const hit = JSON.parse(doc.raw.hitTestInHeaderFooterTarget(page, ctx.sec, ctx.header, ctx.apply, x, y)) as { hit: boolean; paraIndex: number; charOffset: number };
      if (hit.hit) return { ctx, p: hit.paraIndex, o: hit.charOffset };
    }
    const note = JSON.parse(doc.raw.hitTestFootnote(page, x, y)) as { hit: boolean };
    if (note.hit) {
      const hit = JSON.parse(doc.raw.hitTestInFootnote(page, x, y)) as { hit: boolean; fnParaIndex: number; charOffset: number; footnoteIndex: number };
      if (hit.hit) {
        const from = JSON.parse(doc.raw.getPageFootnoteInfo(page, hit.footnoteIndex)) as { sectionIdx: number; paraIdx: number; controlIdx: number; sourceType: string };
        if (from.sourceType === "body") return { ctx: { t: "note", sec: from.sectionIdx, para: from.paraIdx, ctl: from.controlIdx }, p: hit.fnParaIndex, o: hit.charOffset };
      }
    }
    return doc.hitTest(page, x, y)?.pos ?? null;
  }

  /** The topmost picture, shape or equation at a point. Text boxes count only near their edge. */
  private objectAt({ page, x, y }: Point): ObjectRef | null {
    const slack = 4 / this.zoom;
    const found = this.editor.doc.objects(page).filter((object) => {
      if (object.type === "table") return false;
      const inside = x >= object.x - slack && x <= object.x + object.w + slack && y >= object.y - slack && y <= object.y + object.h + slack;
      if (!inside) return false;
      if (object.type !== "shape" && object.type !== "group") return true;
      const deep = x > object.x + slack && x < object.x + object.w - slack && y > object.y + slack && y < object.y + object.h - slack;
      if (!deep) return true;
      const hit = this.editor.doc.hitTest(page, x, y);
      const inner = hit?.pos.ctx.t === "cell" && hit.pos.ctx.para === object.para && hit.pos.ctx.path.at(-1)?.controlIndex === object.ctl;
      return !inner;
    });
    return found.sort((a, b) => b.plane - a.plane || b.z - a.z || a.w * a.h - b.w * b.h)[0] ?? null;
  }

  /** The border between cells of the current table near a point. */
  private edgeAt({ page, x, y }: Point): { table: TableRef; cell: Cell; axis: "col" | "row" } | null {
    const reach = 4 / this.zoom;
    const { editor } = this;
    const table = editor.object ? null : editor.table;
    if (!table) return null;
    for (const cell of editor.doc.cells(table)) {
      if (cell.pageIndex !== page) continue;
      if (Math.abs(cell.x + cell.w - x) < reach && y > cell.y && y < cell.y + cell.h) return { table, cell, axis: "col" };
      if (Math.abs(cell.y + cell.h - y) < reach && x > cell.x && x < cell.x + cell.w) return { table, cell, axis: "row" };
    }
    return null;
  }

  private listenToPointer() {
    const { holder, editor } = this;
    holder.addEventListener("dblclick", (event) => event.preventDefault());
    holder.addEventListener("pointerdown", (event) => {
      if (event.button === 2) return;
      const point = this.pointOf(event);
      if (!point || event.button !== 0) return;
      const touch = event.pointerType === "touch";
      if (!touch) event.preventDefault();
      this.focus();
      this.press(event, point);
    });
    holder.addEventListener("pointermove", (event) => {
      if (this.dragging || !editor.ready || event.pointerType === "touch") return;
      const point = this.pointOf(event);
      const edge = point && this.edgeAt(point);
      const handle = (event.target as HTMLElement).dataset?.handle;
      holder.style.cursor = handle ? "" : edge ? (edge.axis === "col" ? "col-resize" : "row-resize") : point && this.objectAt(point) ? "move" : editor.painter ? "copy" : "text";
    });
    this.scroller.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      const point = this.pointOf(event);
      if (point && !(event.target as Element).closest(".frame,.selected,.cell-selected")) {
        const object = this.objectAt(point);
        const pos = this.posAt(point);
        if (object) editor.selectObject(object);
        else if (pos && !editor.block) editor.select(pos);
      }
      this.onContext(event);
    });
    this.scroller.addEventListener("wheel", (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      this.setZoom(this.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });
    for (const type of ["dragover", "drop"] as const) {
      this.scroller.addEventListener(type, (event) => {
        const files = [...(event.dataTransfer?.items ?? [])].filter((item) => item.kind === "file");
        if (!files.length || !files.every((item) => item.type.startsWith("image/"))) return;
        event.preventDefault();
        event.stopPropagation();
        if (type === "drop") {
          const point = this.pointOf(event);
          this.onImage([...event.dataTransfer!.files], point && this.posAt(point));
        }
      });
    }
  }

  private lastPress = { time: 0, x: 0, y: 0, count: 0 };

  private press(event: PointerEvent, point: Point) {
    const { editor } = this;
    const last = this.lastPress;
    const count = event.timeStamp - last.time < 450 && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 6 ? last.count + 1 : 1;
    this.lastPress = { time: event.timeStamp, x: event.clientX, y: event.clientY, count };

    const handle = (event.target as HTMLElement).dataset.handle;
    if (handle && editor.object) return this.dragObject(event, editor.object, handle);

    const form = JSON.parse(editor.doc.raw.getFormObjectAt(point.page, point.x, point.y)) as { found: boolean; sec: number; para: number; ci: number; formType: string; value: number; inCell?: boolean; tablePara: number; tableCi: number; cellIdx: number; cellPara: number };
    if (form.found && (form.formType === "CheckBox" || form.formType === "RadioButton")) {
      const value = JSON.stringify({ value: form.formType === "RadioButton" ? 1 : form.value ? 0 : 1 });
      editor.change(L("양식", "Form"), () => (form.inCell
        ? editor.doc.raw.setFormValueInCell(form.sec, form.tablePara, form.tableCi, form.cellIdx, form.cellPara, form.ci, value)
        : editor.doc.raw.setFormValue(form.sec, form.para, form.ci, value)));
      return;
    }

    const edge = this.edgeAt(point);
    if (edge && count === 1) return this.dragEdge(event, edge);

    const object = this.objectAt(point);
    if (object) {
      editor.selectObject(object);
      if (count === 2) return this.onOpenObject(object);
      return this.dragObject(event, object, "move");
    }

    if (count === 2) {
      const band = JSON.parse(editor.doc.raw.hitTestHeaderFooter(point.page, point.x, point.y)) as { hit: boolean; isHeader: boolean };
      if (band.hit && editor.ctx.t !== "hf") return this.enterBand(point.page, band.isHeader);
    }
    if (editor.ctx.t === "hf" && count === 1) {
      const band = JSON.parse(editor.doc.raw.hitTestHeaderFooter(point.page, point.x, point.y)) as { hit: boolean };
      if (!band.hit) editor.select({ ctx: { t: "body", sec: editor.ctx.sec }, p: 0, o: 0 });
    }
    const note = count === 1 && !event.shiftKey ? this.cellNoteAt(point) : null;
    if (note) return this.onCellNote(note);
    const pos = this.posAt(point);
    if (!pos) return;
    if ((event.ctrlKey || event.metaKey) && this.openLink(pos)) return;
    if (count === 2) {
      const { ctx, a, b } = editor.wordAt(pos);
      return editor.select({ ctx, ...b }, { ctx, ...a });
    }
    if (count >= 3) return editor.select({ ...pos, o: editor.doc.paraLength(pos.ctx, pos.p) }, { ...pos, o: 0 });
    if (event.pointerType === "touch") return editor.select(pos);
    if (event.shiftKey) editor.select(pos, editor.selection.anchor);
    else editor.select(pos);
    this.dragText(event, editor.selection.anchor);
  }

  private openLink({ ctx, p, o }: Pos): boolean {
    if (ctx.t !== "body" && ctx.t !== "cell") return false;
    const { doc } = this.editor;
    const target = ctx.t === "body" ? { section: ctx.sec, para: p, cellPath: [] } : { section: ctx.sec, para: ctx.para, cellPath: ctx.path.map((step, index) => [step.controlIndex, step.cellIndex, index === ctx.path.length - 1 ? p : step.cellParaIndex]) };
    try {
      const at = doc.toText(ctx, p, o);
      const { links } = JSON.parse(doc.raw.getHyperlinkContext(JSON.stringify(target))) as { links: { start: number; end: number; uri?: string }[] };
      const uri = links.find(({ start, end }) => at >= start && at <= end)?.uri;
      // Documents may hold links of any kind; only these are safe to follow.
      if (!uri || !/^(https?|mailto):/i.test(uri)) return false;
      window.open(uri, "_blank", "noopener,noreferrer");
      return true;
    } catch {
      return false;
    }
  }

  enterBand(page: number, header: boolean) {
    const { editor } = this;
    const { sectionIndex: sec, applyTo: apply } = JSON.parse(editor.doc.raw.getHeaderFooterEditTarget(page, header)) as { sectionIndex: number; applyTo: number };
    const exists = (JSON.parse(editor.doc.raw.getHeaderFooter(sec, header, apply)) as { exists: boolean }).exists;
    if (!exists) editor.change(header ? L("머리말 만들기", "Add header") : L("꼬리말 만들기", "Add footer"), () => editor.doc.raw.createHeaderFooter(sec, header, apply));
    editor.lastPage = page;
    const ctx = { t: "hf", sec, header, apply } as const;
    editor.select({ ctx, p: 0, o: editor.doc.paraLength(ctx, 0) });
  }

  /** Follows the pointer until it is let go. Near the edge of the view, the pages scroll along. */
  private follow(event: PointerEvent, move: (event: PointerEvent) => void, end: (event: PointerEvent | null) => void) {
    this.dragging = true;
    let latest = event;
    const timer = setInterval(() => {
      const box = this.scroller.getBoundingClientRect();
      const over = latest.clientY < box.top + 24 ? latest.clientY - box.top - 24 : latest.clientY > box.bottom - 24 ? latest.clientY - box.bottom + 24 : 0;
      if (over) {
        this.scroller.scrollTop += clamp(over, -40, 40);
        move(latest);
      }
    }, 30);
    const stop = (last: PointerEvent | null) => {
      clearInterval(timer);
      this.dragging = false;
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onCancel);
      end(last);
    };
    const onMove = (next: PointerEvent) => { latest = next; move(next); };
    const onUp = (next: PointerEvent) => stop(next);
    const onCancel = () => stop(null);
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onCancel);
  }

  private dragText(event: PointerEvent, anchor: Pos) {
    const { editor } = this;
    const table = editor.doc.tableAt(anchor.ctx);
    this.follow(event, (next) => {
      const point = this.pointOf(next, true);
      const pos = point && this.posAt(point);
      if (!pos) return;
      const over = editor.doc.tableAt(pos.ctx);
      if (table && over && over.cell !== table.cell && over.para === table.para && over.sec === table.sec && JSON.stringify(over.path) === JSON.stringify(table.path)) {
        const cells = editor.doc.cells(table);
        const a = cells.find(({ cellIdx }) => cellIdx === table.cell);
        const b = cells.find(({ cellIdx }) => cellIdx === over.cell);
        if (a && b) editor.selectBlock({ table, r0: Math.min(a.row, b.row), c0: Math.min(a.col, b.col), r1: Math.max(a.row + a.rowSpan, b.row + b.rowSpan) - 1, c1: Math.max(a.col + a.colSpan, b.col + b.colSpan) - 1 });
        return;
      }
      if (!editor.block && sameCtx(pos.ctx, editor.ctx) && comparePlace(pos, editor.caret) === 0) return;
      editor.select(pos, anchor);
    }, () => {
      if (editor.painter && (!editor.collapsed || editor.block)) editor.usePainter();
      else if (editor.painter) editor.usePainter();
      this.schedule();
    });
  }

  private dragEdge(event: PointerEvent, { table, cell, axis }: { table: TableRef; cell: Cell; axis: "col" | "row" }) {
    const { editor } = this;
    const from = axis === "col" ? event.clientX : event.clientY;
    const cells = editor.doc.cells(table).filter(({ pageIndex }) => pageIndex === cell.pageIndex);
    const left = Math.min(...cells.map((one) => one.x)), top = Math.min(...cells.map((one) => one.y));
    const right = Math.max(...cells.map((one) => one.x + one.w)), bottom = Math.max(...cells.map((one) => one.y + one.h));
    const guide = axis === "col" ? this.box(cell.pageIndex, cell.x + cell.w, top, 0, bottom - top, "guide") : this.box(cell.pageIndex, left, cell.y + cell.h, right - left, 0, "guide");
    let delta = 0;
    this.follow(event, (next) => {
      delta = ((axis === "col" ? next.clientX : next.clientY) - from) / this.zoom;
      delta = Math.max(delta, 12 - (axis === "col" ? cell.w : cell.h));
      guide.style.transform = axis === "col" ? `translateX(${delta * this.zoom}px)` : `translateY(${delta * this.zoom}px)`;
    }, () => {
      guide.remove();
      if (Math.abs(delta) < 1) return this.schedule();
      const change = Math.round(delta * HU_PER_PX);
      const seen = new Set<number>();
      const updates: { cellIdx: number; widthDelta?: number; heightDelta?: number }[] = [];
      for (const one of editor.doc.cells(table)) {
        if (seen.has(one.cellIdx)) continue;
        seen.add(one.cellIdx);
        if (axis === "row") {
          if (one.row + one.rowSpan === cell.row + cell.rowSpan) updates.push({ cellIdx: one.cellIdx, heightDelta: change });
        } else if (one.col + one.colSpan === cell.col + cell.colSpan) updates.push({ cellIdx: one.cellIdx, widthDelta: change });
        // The column behind gives or takes the space, so that the table keeps its width.
        else if (one.col === cell.col + cell.colSpan) updates.push({ cellIdx: one.cellIdx, widthDelta: -change });
      }
      editor.change(L("셀 크기", "Resize cells"), () => editor.doc.raw.resizeTableCellsByPath(table.sec, table.para, JSON.stringify(table.path), JSON.stringify(updates)));
    });
  }

  private dragObject(event: PointerEvent, object: ObjectRef, handle: string) {
    const { editor } = this;
    const start = { x: event.clientX, y: event.clientY };
    const props = editor.doc.objectProps(object);
    const inline = props.treatAsChar === true;
    const frame = this.pages[object.page]?.layer.querySelector<HTMLElement>(".frame") ?? (this.overlay(), this.pages[object.page]?.layer.querySelector<HTMLElement>(".frame"));
    if (!frame) return;
    let box = { x: 0, y: 0, w: object.w, h: object.h };
    let turn = 0;
    let used = false;
    this.follow(event, (next) => {
      const dx = (next.clientX - start.x) / this.zoom;
      const dy = (next.clientY - start.y) / this.zoom;
      if (!used && Math.hypot(dx, dy) < 3 / this.zoom) return;
      used = true;
      if (handle === "rotate") {
        const outer = frame.getBoundingClientRect();
        turn = Math.round((Math.atan2(next.clientY - outer.top - outer.height / 2, next.clientX - outer.left - outer.width / 2) * 180) / Math.PI + 90);
        if (next.shiftKey) turn = Math.round(turn / 15) * 15;
        frame.style.transform = `rotate(${turn}deg)`;
        return;
      }
      if (handle === "move") {
        if (!inline) box = { ...box, x: dx, y: dy };
      } else {
        const east = handle.includes("e"), west = handle.includes("w"), north = handle.includes("n"), south = handle.includes("s");
        let w = Math.max(8, object.w + (east ? dx : west ? -dx : 0));
        let height = Math.max(8, object.h + (south ? dy : north ? -dy : 0));
        // Corners of pictures keep the proportions; Shift turns this around.
        if (handle.length === 2 && (object.type === "image") !== next.shiftKey) {
          const scale = Math.max(w / object.w, height / object.h);
          [w, height] = [object.w * scale, object.h * scale];
        }
        box = { x: west ? object.w - w : 0, y: north ? object.h - height : 0, w, h: height };
      }
      Object.assign(frame.style, { left: `${(object.x + box.x) * this.zoom}px`, top: `${(object.y + box.y) * this.zoom}px`, width: `${box.w * this.zoom}px`, height: `${box.h * this.zoom}px` });
    }, () => {
      if (!used) return this.schedule();
      const change: Record<string, unknown> = {};
      const hu = (px: number) => Math.round(px * HU_PER_PX);
      if (handle === "rotate") change.rotationAngle = ((turn % 360) + 360) % 360;
      else {
        if (handle !== "move" && object.type !== "table") {
          change.width = hu(box.w);
          change.height = hu(box.h);
        }
        if (!inline && (box.x || box.y)) {
          change.horzOffset = Number(props.horzOffset ?? 0) + hu(box.x);
          change.vertOffset = Number(props.vertOffset ?? 0) + hu(box.y);
        }
      }
      editor.change(L("개체 바꾸기", "Change object"), () => {
        if (object.type === "table" && handle === "se") {
          const table = editor.doc.tableOf(object);
          editor.doc.raw.scaleTableByPath(table.sec, table.para, JSON.stringify(table.path), hu(box.w), hu(box.h));
        } else if (Object.keys(change).length) editor.doc.setObjectProps(object, change);
      });
      editor.selectObject(object);
    });
  }

  // Keyboard

  focus() { this.input.focus({ preventScroll: true }); }

  private listenToKeys() {
    const { input, editor } = this;
    let composition = "";
    input.addEventListener("compositionstart", () => {
      if (editor.isComposing) editor.endComposition(composition);
      composition = "";
    });
    // A letter that is being put together stays where it is when the mouse goes elsewhere.
    addEventListener("pointerdown", () => {
      if (!editor.isComposing) return;
      input.blur();
      this.focus();
    }, true);
    input.addEventListener("compositionupdate", (event) => {
      composition = event.data;
      if (composition || editor.isComposing) editor.compose(composition);
    });
    input.addEventListener("compositionend", (event) => {
      if (editor.isComposing || event.data) {
        if (!editor.isComposing) editor.compose("");
        editor.endComposition(event.data);
      }
      input.value = "";
    });
    input.addEventListener("input", (event) => {
      const { inputType, isComposing } = event as InputEvent;
      if (isComposing || inputType === "insertCompositionText" || inputType === "insertFromComposition") return;
      const text = input.value;
      input.value = "";
      if (inputType === "deleteContentBackward") return editor.erase(-1);
      if (text) editor.type(text);
    });
    input.addEventListener("beforeinput", (event) => {
      // Phones send these instead of keys.
      if (event.isComposing) return;
      if (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") {
        event.preventDefault();
        editor.enter();
      } else if (event.inputType === "deleteContentBackward" && !input.value) {
        event.preventDefault();
        editor.erase(-1);
      }
    });
    input.addEventListener("keydown", (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      // Browsers paste with this key as well, but their event does not tell.
      this.plainPaste = event.shiftKey && (event.ctrlKey || event.metaKey) && event.code === "KeyV";
      if (this.onKey(event) || this.key(event)) event.preventDefault();
    });
    for (const type of ["copy", "cut"] as const) {
      input.addEventListener(type, (event) => {
        event.preventDefault();
        const copied = editor.copy();
        if (!copied) return;
        event.clipboardData?.setData("text/plain", copied.text);
        if (copied.html) event.clipboardData?.setData("text/html", copied.html);
        if (type === "cut") editor.removeSelection();
      });
    }
    input.addEventListener("paste", (event) => {
      event.preventDefault();
      const data = event.clipboardData;
      if (!data) return;
      const text = data.getData("text/plain");
      const images = [...data.files].filter((file) => file.type.startsWith("image/"));
      if (images.length && !text && editor.clip?.kind !== "object") return this.onImage(images, null);
      editor.paste(text, data.getData("text/html"), this.plainPaste);
      this.plainPaste = false;
    });
    input.addEventListener("focus", () => this.scroller.classList.add("focused"));
    input.addEventListener("blur", () => this.scroller.classList.remove("focused"));
  }

  private plainPaste = false;
  private key(event: KeyboardEvent): boolean {
    const { editor } = this;
    const { key, shiftKey: shift } = event;
    const mod = event.ctrlKey || event.metaKey;
    const { block, object } = editor;

    if (key === "Escape") {
      if (editor.painter) { editor.painter = null; editor.emit("selection"); }
      else if (object?.type === "table") editor.select({ ctx: editor.doc.cellCtx(editor.doc.tableOf(object), 0), p: 0, o: 0 });
      else if (object || block) editor.select(editor.caret);
      else if (editor.ctx.t === "hf") {
        const pos = this.posAtTop();
        editor.select(pos ?? { ctx: { t: "body", sec: 0 }, p: 0, o: 0 });
      } else if (editor.ctx.t === "note") editor.select({ ctx: { t: "body", sec: editor.ctx.sec }, p: editor.ctx.para, o: 0 });
      else if (!editor.collapsed) editor.select(editor.caret);
      return true;
    }
    if (object && !mod && key.startsWith("Arrow")) {
      if (object.type === "table" || object.type === "equation") return true;
      const props = editor.doc.objectProps(object);
      if (props.treatAsChar) return true;
      const step = (shift ? 10 : 1) * HU_PER_PX;
      const across = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
      const down = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
      editor.change(L("개체 옮기기", "Move object"), () => editor.doc.setObjectProps(object, { horzOffset: Number(props.horzOffset) + across, vertOffset: Number(props.vertOffset) + down }), "move");
      editor.selectObject(object);
      return true;
    }
    if (block && key.startsWith("Arrow") && !mod) {
      const { rowCount, colCount } = editor.doc.dimensions(block.table);
      const next = { ...block };
      if (key === "ArrowLeft") next.c1 = Math.max(0, next.c1 - 1);
      if (key === "ArrowRight") next.c1 = Math.min(colCount - 1, next.c1 + 1);
      if (key === "ArrowUp") next.r1 = Math.max(0, next.r1 - 1);
      if (key === "ArrowDown") next.r1 = Math.min(rowCount - 1, next.r1 + 1);
      if (shift) { next.r0 = Math.min(next.r0, next.r1); next.c0 = Math.min(next.c0, next.c1); } else { next.r0 = next.r1; next.c0 = next.c1; }
      editor.selectBlock(next);
      return true;
    }
    const byWord = event.ctrlKey || event.altKey;
    switch (key) {
      case "ArrowLeft": event.metaKey ? editor.moveToLineEdge(false, shift) : editor.moveBy(-1, shift, byWord); return true;
      case "ArrowRight": event.metaKey ? editor.moveToLineEdge(true, shift) : editor.moveBy(1, shift, byWord); return true;
      case "ArrowUp": event.metaKey ? editor.moveToEdge(false, shift) : editor.moveLine(-1, shift); return true;
      case "ArrowDown": event.metaKey ? editor.moveToEdge(true, shift) : editor.moveLine(1, shift); return true;
      case "Home": mod ? editor.moveToEdge(false, shift) : editor.moveToLineEdge(false, shift); return true;
      case "End": mod ? editor.moveToEdge(true, shift) : editor.moveToLineEdge(true, shift); return true;
      case "PageUp": case "PageDown": this.movePage(key === "PageDown" ? 1 : -1, shift); return true;
      case "Backspace": editor.erase(-1, byWord); return true;
      case "Delete": editor.erase(1, byWord); return true;
      case "Tab": editor.tab(shift); return true;
      case "Insert": editor.overwrite = !editor.overwrite; editor.emit("selection"); return true;
      case "Enter":
        if (object) this.onOpenObject(object);
        else if (shift && !mod) editor.change(L("줄 바꿈", "Line break"), () => editor.select(editor.doc.insert(editor.collapsed ? editor.caret : editor.doc.remove(editor.range), "\n")));
        else if (!mod) editor.enter();
        else return false;
        return true;
      case "F5": {
        const table = editor.table;
        if (!table || table.cell < 0) return !!table;
        const cell = editor.doc.cells(table).find(({ cellIdx }) => cellIdx === table.cell);
        if (cell) editor.selectBlock({ table, r0: cell.row, c0: cell.col, r1: cell.row + cell.rowSpan - 1, c1: cell.col + cell.colSpan - 1 });
        return true;
      }
    }
    return false;
  }

  private posAtTop(): Pos | null {
    const info = this.pages[this.page]?.info;
    return info ? this.editor.doc.hitTest(this.page, info.bodyLeft + 1, info.height / 3)?.pos ?? null : null;
  }

  private movePage(delta: 1 | -1, extend: boolean) {
    const rect = this.editor.caretRect;
    const page = rect && this.pages[rect.pageIndex];
    if (!page) return;
    const step = this.scroller.clientHeight * 0.85;
    const y = page.element.offsetTop + rect.y * this.zoom + delta * step;
    const index = this.pages.findIndex(({ element }) => y < element.offsetTop + element.offsetHeight);
    const to = this.pages[index < 0 ? this.pages.length - 1 : index];
    const pos = this.editor.doc.hitTest(to.info.pageIndex, rect.x, clamp((y - to.element.offsetTop) / this.zoom, 0, to.info.height))?.pos;
    if (!pos) return;
    this.scroller.scrollTop += delta * step;
    this.editor.select(pos, extend ? this.editor.selection.anchor : pos);
  }
}
