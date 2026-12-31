import type { Editor } from "../editor/editor.ts";
import type { PageView } from "../editor/view.ts";
import { findContents, writeContents } from "../engine/contents.ts";
import { done, OBJECT, pathOf } from "../engine/doc.ts";
import type { ObjectRef, Pos } from "../engine/types.ts";
import { L } from "../i18n.ts";
import { HU_PER_PX, clamp, colorToHex, h, hexToColor, length, mmToHu } from "../util.ts";
import { check, choice, closePopover, colorButton, dialog, field, home, numberInput, segments, textInput, toast } from "./kit.ts";

const J = JSON.stringify;
const inFlow = (pos: Pos) => pos.ctx.t === "body" || pos.ctx.t === "cell";

function needsFlow(editor: Editor) {
  if (inFlow(editor.caret)) return true;
  toast(L("본문이나 표 안에서 쓸 수 있습니다", "This works in the text or in a table"));
  return false;
}

// Insert

export function tablePicker(editor: Editor): HTMLElement {
  const label = h("p", { class: "hint" }, L("표 크기를 고르세요", "Choose a size"));
  const cells: HTMLElement[] = [];
  const paint = (row: number, col: number) => {
    cells.forEach((cell, index) => cell.classList.toggle("on", Math.floor(index / 10) <= row && index % 10 <= col));
    label.textContent = L(`${row + 1}줄 × ${col + 1}칸`, `${row + 1} × ${col + 1}`);
  };
  for (let index = 0; index < 80; index++) {
    const row = Math.floor(index / 10), col = index % 10;
    cells.push(h("button", { type: "button", tabIndex: index ? -1 : 0, "aria-label": L(`${row + 1}줄 ${col + 1}칸`, `${row + 1} by ${col + 1}`), onpointerenter: () => paint(row, col), onfocus: () => paint(row, col), onclick: () => {
      closePopover();
      insertTable(editor, row + 1, col + 1);
      home.focus();
    }, onkeydown: (event: KeyboardEvent) => {
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 10, ArrowUp: -10 }[event.key];
      if (step) { event.preventDefault(); cells[index + step]?.focus(); }
    } }));
  }
  return h("div", { class: "table-picker" }, h("div", { class: "grid" }, ...cells), label);
}

export function insertTable(editor: Editor, rowCount: number, colCount: number) {
  if (!needsFlow(editor)) return;
  editor.change(L("표 넣기", "Insert table"), () => {
    const { ctx, p, o } = editor.collapsed ? editor.caret : editor.doc.remove(editor.range);
    if (ctx.t === "body") {
      const { paraIdx, controlIdx } = JSON.parse(editor.doc.raw.createTableEx(J({ sectionIdx: ctx.sec, paraIdx: p, charOffset: o, rowCount, colCount }))) as { paraIdx: number; controlIdx: number };
      editor.select({ ctx: { t: "cell", sec: ctx.sec, para: paraIdx, path: [{ controlIndex: controlIdx, cellIndex: 0, cellParaIndex: 0 }] }, p: 0, o: 0 });
    } else if (ctx.t === "cell") {
      const { cellPath } = done(editor.doc.raw.createTableInCellByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), o, J({ rowCount, colCount }))) as { cellPath?: { controlIndex: number; cellIndex: number; cellParaIndex: number }[] };
      if (cellPath) editor.select({ ctx: { t: "cell", sec: ctx.sec, para: ctx.para, path: cellPath }, p: 0, o: 0 });
    }
  });
}

export async function insertImages(editor: Editor, files: File[], at: Pos | null) {
  if (!needsFlow(editor)) return;
  for (const file of files) {
    let blob: Blob = file;
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      toast(L(`‘${file.name}’을 그림으로 읽을 수 없습니다`, `“${file.name}” is not a picture that can be read`), { kind: "error" });
      continue;
    }
    // Hangul reads these; the others are turned into PNG.
    let extension = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/bmp": "bmp" }[file.type];
    if (!extension) {
      const canvas = h("canvas", { width: bitmap.width, height: bitmap.height });
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
      blob = await new Promise<Blob>((resolve) => canvas.toBlob((png) => resolve(png!), "image/png"));
      extension = "png";
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    editor.change(L("그림 넣기", "Insert picture"), () => {
      const pos = at ?? (editor.collapsed ? editor.caret : editor.doc.remove(editor.range));
      const { ctx, p, o } = pos;
      if (ctx.t !== "body" && ctx.t !== "cell") return;
      const info = editor.doc.pages()[clamp(editor.doc.caretRect(pos)?.pageIndex ?? 0, 0, editor.doc.pageCount - 1)];
      let room = info.columns?.[0]?.width ?? info.bodyRight - info.bodyLeft;
      if (ctx.t === "cell") {
        const table = editor.doc.tableAt(ctx);
        const cell = table && editor.doc.cells(table).find(({ cellIdx }) => cellIdx === table.cell);
        if (cell) room = cell.w - 14;
      }
      const scale = Math.min(1, room / bitmap.width, (info.height * 0.6) / bitmap.height);
      const width = Math.round(bitmap.width * scale * HU_PER_PX), height = Math.round(bitmap.height * scale * HU_PER_PX);
      if (ctx.t === "body") {
        const { paraIdx, controlIdx } = done(editor.doc.raw.insertPictureEx(J({ sectionIdx: ctx.sec, paraIdx: p, charOffset: o, width, height, naturalWidthPx: bitmap.width, naturalHeightPx: bitmap.height, extension, description: file.name }), bytes));
        editor.doc.raw.setPictureProperties(ctx.sec, paraIdx ?? p, controlIdx ?? 0, J({ treatAsChar: true }));
        editor.select({ ctx, p: paraIdx ?? p, o: Math.min(o + 1, editor.doc.paraLength(ctx, paraIdx ?? p)) });
      } else {
        const path = pathOf(ctx.path, p);
        const { controlIdx } = done(editor.doc.raw.insertPictureInCell(ctx.sec, ctx.para, o, path, bytes, width, height, bitmap.width, bitmap.height, extension, file.name));
        editor.doc.raw.setCellPicturePropertiesByPath(ctx.sec, ctx.para, path, controlIdx ?? 0, J({ treatAsChar: true }));
        editor.select({ ctx, p, o: Math.min(o + 1, editor.doc.paraLength(ctx, p)) });
      }
    });
    bitmap.close();
  }
}
export function pickImages(editor: Editor) {
  const input = h("input", { type: "file", accept: "image/*", multiple: true, onchange: () => void insertImages(editor, [...(input.files ?? [])], null) });
  input.click();
}

export type ShapeKind = "rectangle" | "roundrect" | "ellipse" | "line" | "arrow" | "textbox";
export function insertShape(editor: Editor, view: PageView, kind: ShapeKind) {
  const { ctx, p } = editor.caret;
  if (ctx.t !== "body") return toast(L("도형은 본문에 캐럿을 두고 넣으세요", "Place the caret in the text to add a shape"));
  const rect = editor.caretRect;
  editor.change(L("도형 넣기", "Insert shape"), () => {
    const flat = kind === "line" || kind === "arrow";
    const width = mmToHu(kind === "textbox" ? 70 : 45), height = flat ? 0 : mmToHu(kind === "textbox" ? 25 : 30);
    const { paraIdx, controlIdx } = done(editor.doc.raw.createShapeControl(J({
      sectionIdx: ctx.sec, paraIdx: p, charOffset: editor.caret.o, width, height, horzOffset: Math.round((rect?.x ?? 120) * HU_PER_PX), vertOffset: Math.round(((rect?.y ?? 120) + 24) * HU_PER_PX),
      treatAsChar: false, textWrap: kind === "textbox" ? "TopAndBottom" : "InFrontOfText", shapeType: kind === "arrow" ? "line" : kind,
    })));
    // The engine makes plain rectangles of arrows and round ones, so those are formed here.
    editor.doc.raw.setShapeProperties(ctx.sec, paraIdx ?? p, controlIdx ?? 0, J({ borderColor: hexToColor("#2443a8"), borderWidth: 85, ...(kind === "arrow" ? { arrowEnd: 1 } : {}), ...(kind === "roundrect" ? { roundRate: 20 } : {}), ...(flat || kind === "textbox" ? {} : { fillType: "solid", fillBgColor: hexToColor("#e9edf8") }) }));
    if (kind === "textbox") return editor.select({ ctx: { t: "cell", sec: ctx.sec, para: paraIdx ?? p, path: [{ controlIndex: controlIdx ?? 0, cellIndex: 0, cellParaIndex: 0 }] }, p: 0, o: 0 });
    for (const page of [rect?.pageIndex ?? 0, (rect?.pageIndex ?? 0) + 1]) {
      const object = page < editor.doc.pageCount ? editor.doc.objects(page).find((one) => one.type !== "table" && one.para === (paraIdx ?? p) && one.ctl === controlIdx && !one.path.length) : undefined;
      if (object) return editor.selectObject(object);
    }
  });
  view.focus();
}

const linkTarget = ({ ctx, p }: Pos) => (ctx.t === "body"
  ? { section: ctx.sec, para: p, cellPath: [] as number[][] }
  : ctx.t === "cell" ? { section: ctx.sec, para: ctx.para, cellPath: ctx.path.map((step, index) => [step.controlIndex, step.cellIndex, index === ctx.path.length - 1 ? p : step.cellParaIndex]) } : null);
interface LinkInfo { start: number; end: number; uri?: string; fieldId: number }
function linkAt(editor: Editor): LinkInfo | undefined {
  const { ctx, p, o } = editor.caret;
  const target = linkTarget(editor.caret);
  if (!target) return undefined;
  const at = editor.doc.toText(ctx, p, o);
  return (JSON.parse(editor.doc.raw.getHyperlinkContext(J(target))) as { links: LinkInfo[] }).links.find(({ start, end }) => at >= start && at <= end);
}

export async function editLink(editor: Editor) {
  if (!needsFlow(editor)) return;
  const old = linkAt(editor);
  const { ctx, a, b } = editor.range;
  if (a.p !== b.p) return toast(L("링크는 한 문단 안에서 만들 수 있습니다", "A link has to stay in one paragraph"));
  const uri = textInput(old?.uri ?? "", { placeholder: "https://", required: true, inputMode: "url" });
  const text = textInput(editor.doc.textOf(editor.range), { placeholder: L("비우면 주소를 표시합니다", "Empty shows the address") });
  let remove = false;
  const address = await dialog({
    title: L("링크", "Link"),
    body: h("div", {}, field(L("주소", "Address"), uri), !old && editor.collapsed && field(L("표시할 글", "Text"), text)),
    ok: old ? L("바꾸기", "Change") : L("넣기", "Insert"),
    extra: old && h("button", { class: "button", formNoValidate: true, onclick: () => (remove = true) }, L("링크 지우기", "Remove link")),
    read: () => {
      if (remove) return "-";
      const value = uri.value.trim();
      const full = /^[a-z][a-z\d+.-]*:/i.test(value) ? value : /^[^\s@]+@[^\s@]+\.\w+$/.test(value) ? `mailto:${value}` : `https://${value}`;
      if (/^(https?|mailto|tel|ftp):/i.test(full)) return full;
      toast(L("웹, 메일, 전화 주소만 넣을 수 있습니다", "Only web, mail and phone addresses work"), { kind: "error" });
      return undefined;
    },
  });
  if (!address) return;
  editor.change(L("링크", "Link"), () => {
    const target = linkTarget(editor.caret)!;
    if (old) {
      if (remove) editor.doc.raw.removeHyperlinkEx(J({ target, fieldId: old.fieldId, restoreFormatting: true }));
      else editor.doc.raw.updateHyperlinkEx(J({ target, fieldId: old.fieldId, uri: address }));
      return;
    }
    let to = b.o;
    if (editor.collapsed) {
      const shown = text.value || address.replace(/^mailto:/, "");
      editor.doc.insert({ ctx, ...a }, shown);
      to = a.o + length(shown);
    }
    editor.doc.raw.insertHyperlinkEx(J({ target, start: editor.doc.toText(ctx, a.p, a.o), end: editor.doc.toText(ctx, a.p, to), uri: address }));
    editor.select({ ctx, p: a.p, o: Math.min(to, editor.doc.paraLength(ctx, a.p)) });
  });
}

const EQUATIONS: [string, string][] = [
  ["a/b", "a over b"], ["x^2", "x^{2}"], ["x_1", "x_{1}"], ["√x", "sqrt {x}"], ["∛x", "root {3} of {x}"], ["Σ", "sum _{k=1} ^{n} {a_k}"], ["∫", "int _{a} ^{b} {f(x) dx}"], ["lim", "lim _{x -> 0} {f(x)}"],
  ["( )", "left ( {a over b} right )"], ["행렬", "{pmatrix{a & b # c & d}}"], ["경우", "{cases{x & (x >= 0) # -x & (x < 0)}}"], ["≤", "<="], ["≥", ">="], ["≠", "!="], ["±", "+-"], ["×", "times"], ["÷", "div"], ["∞", "inf"], ["→", "->"],
  ["α", "alpha"], ["β", "beta"], ["γ", "gamma"], ["θ", "theta"], ["λ", "lambda"], ["μ", "mu"], ["π", "pi"], ["σ", "sigma"], ["ω", "omega"], ["Δ", "DELTA"], ["벡터", "vec {a}"], ["평균", "bar {x}"], ["미분", "{dy} over {dx}"],
];
export async function editEquation(editor: Editor, object: ObjectRef | null) {
  if (!object && !needsFlow(editor)) return;
  const props = object ? (editor.doc.objectProps(object) as { script: string; fontSize: number; color: number }) : { script: "", fontSize: Number(editor.charProps.fontSize ?? 1000), color: 0 };
  const preview = h("div", { class: "equation-preview" });
  let color = props.color;
  const draw = () => {
    let svg = "";
    try { svg = script.value.trim() ? editor.doc.raw.renderEquationPreview(script.value, 2200, 0) : ""; } catch { /* Not finished yet. */ }
    const image = svg && new Image();
    if (image) image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    preview.replaceChildren(image || h("span", {}, L("미리 보기", "Preview")));
  };
  const script = h("textarea", { rows: 3, value: props.script, spellcheck: false, required: true, placeholder: "x = {-b +- sqrt {b^2 -4ac}} over {2a}", oninput: draw });
  const size = numberInput(props.fontSize / 100, { min: 4, max: 100, unit: "pt" });
  const palette = h("div", { class: "symbols small" }, ...EQUATIONS.map(([face, code]) => h("button", { type: "button", title: code, onclick: () => {
    const before = script.value.slice(0, script.selectionStart);
    script.setRangeText(`${before && !/\s$/.test(before) ? " " : ""}${code} `, script.selectionStart, script.selectionEnd, "end");
    script.focus();
    draw();
  } }, face)));
  const swatch = h("span", {});
  const paint = () => swatch.replaceChildren(colorButton(colorToHex(color), L("색", "Color"), null, (next) => { color = hexToColor(next!); paint(); }));
  paint();
  draw();
  const result = await dialog({ title: L("수식", "Equation"), wide: true, body: h("div", {}, preview, script, palette, h("div", { class: "row" }, field(L("크기", "Size"), size), field(L("색", "Color"), swatch))), ok: object ? L("바꾸기", "Change") : L("넣기", "Insert"), read: () => ({ script: script.value.trim(), fontSize: Math.round(size.number * 100), color }) });
  if (!result) return;
  editor.change(L("수식", "Equation"), () => {
    if (object) return editor.doc.setObjectProps(object, result);
    const { ctx, p, o } = editor.collapsed ? editor.caret : editor.doc.remove(editor.range);
    editor.doc.insertEquation({ ctx, p, o }, result.script, result.fontSize, result.color);
    editor.select({ ctx, p, o: Math.min(o + 1, editor.doc.paraLength(ctx, p)) });
  });
}

const SYMBOLS: [string, string][] = [
  [L("공문", "Office"), "※○●◎□■◇◆△▲▽▼☆★◁▷◀▶♤♣☎☏☞☜✓✔✕✗【】「」『』〔〕《》〈〉‘’“”·…―‥々〃¶§†‡№㈜℡㉿"], [L("번호", "Numbers"), "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅰⅱⅲⅳⅴ㉠㉡㉢㉣㉤㉥㉦㉧㉨㉩㉪㉫㉬㉭㉮㉯㉰㉱㉲㉳㉴㉵㉶㉷㉸㉹㉺㉻"],
  [L("수학", "Math"), "±×÷≠≤≥≒≡∞∴∵∠⊥⌒∂∇√∽∝∫∬∈∋⊆⊇⊂⊃∪∩∧∨¬⇒⇔∀∃∮∑∏"], [L("화살표", "Arrows"), "→←↑↓↔↕↗↘↙↖⇒⇐⇑⇓⇔➔➜➤"], [L("단위", "Units"), "℃℉°′″‰％￦＄￥￡€㎕㎖㎗ℓ㎘㏄㎣㎤㎥㎦㎜㎝㎞㎟㎠㎡㎢㏊㎍㎎㎏㏏㎈㎉㏈㎧㎨㎐㎑㎒㎓Ω㎾㎿"], [L("그리스", "Greek"), "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρστυφχψω"],
];
export function symbolPicker(editor: Editor): HTMLElement {
  const grid = h("div", { class: "symbols" });
  const show = (set: string) => grid.replaceChildren(...[...set].map((char) => h("button", { type: "button", onclick: () => { editor.type(char); } }, char)));
  const tabs = h("div", { class: "tabs" }, ...SYMBOLS.map(([name, set], index) => h("button", { type: "button", "aria-pressed": String(!index), onclick: (event: Event) => {
    tabs.querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button === event.currentTarget)));
    show(set);
  } }, name)));
  show(SYMBOLS[0][1]);
  return h("div", { class: "symbol-picker" }, tabs, grid);
}

export async function insertField(editor: Editor) {
  if (!needsFlow(editor)) return;
  const guide = textInput(L("이곳을 누르고 입력하세요", "Click here to type"), { required: true });
  const name = textInput("");
  const memo = textInput("");
  if (!(await dialog({ title: L("누름틀 넣기", "Insert form field"), body: h("div", {}, field(L("안내문", "Prompt"), guide, L("값이 없을 때 빨간 글씨로 보입니다", "Shown in red while the field is empty")), field(L("필드 이름", "Field name"), name, L("왼쪽 ‘양식’ 창에서 값을 채울 때 보입니다", "Shown in the Form panel")), field(L("도움말", "Help"), memo)), ok: L("넣기", "Insert") }))) return;
  editor.change(L("누름틀", "Form field"), () => {
    const { ctx, p, o } = editor.collapsed ? editor.caret : editor.doc.remove(editor.range);
    const at = editor.doc.toText(ctx, p, o);
    if (ctx.t === "body") done(editor.doc.raw.insertClickHereField(ctx.sec, p, at, guide.value, memo.value, name.value || guide.value, true));
    else if (ctx.t === "cell") done(editor.doc.raw.insertClickHereFieldByPath(ctx.sec, ctx.para, pathOf(ctx.path, p), at, guide.value, memo.value, name.value || guide.value, true));
  });
}

export async function insertBookmark(editor: Editor) {
  if (editor.ctx.t !== "body") return toast(L("책갈피는 본문에 넣을 수 있습니다", "Bookmarks can be added to the main text"));
  const name = textInput(editor.doc.textOf(editor.range).slice(0, 30), { required: true });
  if (!(await dialog({ title: L("책갈피 넣기", "Add bookmark"), body: field(L("이름", "Name"), name), ok: L("넣기", "Add") }))) return;
  const { ctx, a } = editor.range;
  editor.change(L("책갈피", "Bookmark"), () => done(editor.doc.raw.addBookmark(ctx.sec, a.p, editor.doc.toText(ctx, a.p, a.o), name.value)));
}

export async function insertMemo(editor: Editor): Promise<boolean> {
  if (!needsFlow(editor)) return false;
  if (editor.collapsed) {
    const word = editor.wordAt(editor.caret);
    if (word.a.o === word.b.o) { toast(L("메모를 달 글을 먼저 고르세요", "Select the text for the note first")); return false; }
    editor.select({ ctx: word.ctx, ...word.b }, { ctx: word.ctx, ...word.a });
  }
  const { ctx, a, b } = editor.range;
  if (a.p !== b.p) { toast(L("메모는 한 문단 안에서 달 수 있습니다", "A note has to stay in one paragraph")); return false; }
  const author = textInput(localStorage.getItem("hanpen-author") ?? "", { placeholder: L("이름", "Name") });
  const text = h("textarea", { rows: 4, required: true });
  if (!(await dialog({ title: L("메모", "Note"), body: h("div", {}, h("blockquote", {}, editor.doc.textOf(editor.range).slice(0, 120)), field(L("내용", "Text"), text), field(L("작성자", "Author"), author)), ok: L("달기", "Add") }))) return false;
  localStorage.setItem("hanpen-author", author.value);
  return !!editor.change(L("메모", "Note"), () => {
    const from = editor.doc.toText(ctx, a.p, a.o), to = editor.doc.toText(ctx, a.p, b.o);
    const json = J({ author: author.value || L("나", "Me"), text: text.value });
    return ctx.t === "cell" ? done(editor.doc.raw.insertMemoByPath(ctx.sec, ctx.para, pathOf(ctx.path, a.p), from, to, json)) : done(editor.doc.raw.insertMemo(ctx.sec, a.p, from, to, json));
  });
}

export async function insertNote(editor: Editor, end: boolean) {
  if (!needsFlow(editor)) return;
  const label = end ? L("미주", "Endnote") : L("각주", "Footnote"), at = editor.collapsed ? editor.caret : { ctx: editor.ctx, ...editor.range.b };
  if (at.ctx.t === "body") {
    editor.change(label, () => {
      const note = { t: "note", sec: at.ctx.sec, para: at.p, ctl: editor.doc.insertNote(at, end, "") } as const;
      editor.select({ ctx: note, p: 0, o: editor.doc.paraLength(note, 0) });
    });
    return;
  }
  // The caret cannot go into notes of cells, so their text is asked for here.
  const text = h("textarea", { rows: 4, required: true });
  if (!(await dialog({ title: label, ok: L("넣기", "Insert"), body: field(L("내용", "Text"), text, L("나중에 고치려면 쪽 아래의 각주를 누르거나, 번호 옆에 커서를 두고 ‘넣기 > 표 안의 각주 고치기’를 고르세요.", "To change it later, click the footnote at the end of the page, or choose “Insert > Edit note in table” with the caret beside its number.")) }))) return;
  editor.change(label, () => { editor.doc.insertNote(at, end, text.value.trim()); editor.select({ ...at, o: at.o + 1 }); });
}

/** Edits a note in a table, where the caret cannot go. */
export async function editCellNote(editor: Editor, note: { at: Pos; end: boolean; text: string }) {
  if (editor.readOnly) return;
  const { doc, version } = editor, label = note.end ? L("미주 고치기", "Edit endnote") : L("각주 고치기", "Edit footnote");
  const text = h("textarea", { rows: 4, required: true }, note.text);
  let drop = false;
  const remove = h("button", { type: "button", class: "text danger", onclick: () => { drop = true; remove.closest("dialog")!.close("ok"); } }, L("이 각주 지우기", "Delete this note"));
  const ok = await dialog({ title: label, ok: L("고치기", "Save"), body: h("div", {}, field(L("내용", "Text"), text, L("글 가운데 일부만 굵게 한 것 같은 서식은 없어집니다.", "Formatting of single words is lost.")), remove) });
  if ((!ok && !drop) || editor.doc !== doc || editor.version !== version || (!drop && text.value.trim() === note.text)) return;
  editor.change(drop ? L("각주 지우기", "Delete note") : label, () => { doc.replaceCellNote(note, drop ? null : text.value.trim()); editor.select({ ...note.at, o: note.at.o + (drop ? 0 : 1) }); });
}

export async function insertCompose(editor: Editor, kind: "overlap" | "ruby") {
  if (!needsFlow(editor)) return;
  const { ctx, a } = editor.range;
  const main = textInput(editor.doc.textOf(editor.range).replace(/\n/g, "").slice(0, 40), { required: true });
  const ruby = textInput("", { required: kind === "ruby", placeholder: L("위에 작게 놓을 글", "Small text above") });
  let shape = 1;
  const shapes: [number, string, string][] = [[0, "—", L("모양 없음", "None")], [1, "○", L("원", "Circle")], [2, "●", L("검은 원", "Filled circle")], [3, "□", L("사각형", "Square")], [4, "■", L("검은 사각형", "Filled square")], [5, "△", L("삼각형", "Triangle")]];
  const holder = h("span", {});
  const paint = () => holder.replaceChildren(segments(shape, shapes, (next) => { shape = next; paint(); }));
  paint();
  if (!(await dialog({ title: kind === "ruby" ? L("덧말", "Ruby text") : L("글자 겹치기", "Combine characters"), body: h("div", {}, field(kind === "ruby" ? L("본말", "Text") : L("겹칠 글자", "Characters"), main), kind === "ruby" ? field(L("덧말", "Ruby"), ruby) : field(L("모양", "Shape"), holder)), ok: L("넣기", "Insert") }))) return;
  editor.change(L("덧말, 글자 겹치기", "Combined text"), () => {
    if (!editor.collapsed) editor.doc.remove(editor.range);
    const at = editor.doc.toText(ctx, a.p, a.o);
    const { raw } = editor.doc;
    const json = kind === "ruby" ? J({ mainText: main.value, rubyText: ruby.value, below: false, styleId: null }) : J({ text: main.value, shape, innerSize: -2, overlap: true });
    if (ctx.t === "body") done(kind === "ruby" ? raw.insertRuby(ctx.sec, a.p, at, json) : raw.insertCharOverlap(ctx.sec, a.p, at, json));
    else if (ctx.t === "cell") done(kind === "ruby" ? raw.insertRubyByPath(ctx.sec, ctx.para, pathOf(ctx.path, a.p), at, json) : raw.insertCharOverlapByPath(ctx.sec, ctx.para, pathOf(ctx.path, a.p), at, json));
    editor.select({ ctx, p: a.p, o: Math.min(a.o + 1, editor.doc.paraLength(ctx, a.p)) });
  });
}

// Tables

export async function splitCells(editor: Editor) {
  const { table } = editor;
  if (!table) return;
  const rows = numberInput(1, { min: 1, max: 50, step: 1 });
  const cols = numberInput(2, { min: 1, max: 50, step: 1 });
  const same = check(L("줄 높이를 같게", "Equal heights"), true);
  if (!(await dialog({ title: L("셀 나누기", "Split cells"), body: h("div", {}, h("div", { class: "row" }, field(L("줄", "Rows"), rows), field(L("칸", "Columns"), cols)), same), ok: L("나누기", "Split") }))) return;
  const cell = editor.doc.cells(table).find(({ cellIdx }) => cellIdx === table.cell);
  const { r0, c0, r1, c1 } = editor.block ?? { r0: cell!.row, c0: cell!.col, r1: cell!.row, c1: cell!.col };
  editor.change(L("셀 나누기", "Split cells"), () => {
    const path = J(table.path);
    if (r0 === r1 && c0 === c1) editor.doc.raw.splitTableCellIntoByPath(table.sec, table.para, path, r0, c0, rows.number, cols.number, same.input.checked, false);
    else editor.doc.raw.splitTableCellsInRangeByPath(table.sec, table.para, path, r0, c0, r1, c1, rows.number, cols.number, same.input.checked);
    editor.selectBlock(null);
  });
}

export async function tableFormula(editor: Editor) {
  const { table } = editor;
  if (!table || table.cell < 0) return;
  if (table.path.length > 1) return toast(L("표 안의 표에서는 계산식을 쓸 수 없습니다", "Formulas do not work in nested tables"));
  const formula = textInput("=SUM(ABOVE)", { required: true, spellcheck: false });
  const quick = h("div", { class: "chips" }, ...["=SUM(ABOVE)", "=SUM(LEFT)", "=AVG(ABOVE)", "=PRODUCT(LEFT)", "=A1+B1"].map((text) => h("button", { type: "button", onclick: () => (formula.value = text) }, text)));
  if (!(await dialog({ title: L("계산식", "Formula"), body: h("div", {}, field(L("식", "Formula"), formula, L("셀은 A1, B2처럼 씁니다. 위쪽은 ABOVE, 왼쪽은 LEFT입니다.", "Cells are A1, B2 and so on; ABOVE and LEFT mean the cells next to it.")), quick), ok: L("계산", "Calculate") }))) return;
  const cell = editor.doc.cells(table).find(({ cellIdx }) => cellIdx === table.cell)!;
  editor.change(L("계산식", "Formula"), () => {
    const result = done(editor.doc.raw.evaluateTableFormulaEx(J({ sectionIdx: table.sec, parentParaIdx: table.para, controlIdx: table.path[0].controlIndex, targetRow: cell.row, targetCol: cell.col, formula: formula.value, writeResult: true })));
    return result;
  });
}

const CAPTION_CELL = 65534;
/** The caption of a table or a picture, with a number that the engine counts. */
export async function editCaption(editor: Editor) {
  const { doc, object } = editor, { raw } = doc;
  const picture = object?.type === "image" ? object : null, table = picture ? null : editor.table;
  if (!picture && !table) return;
  if (picture?.path.length) return toast(L("표 안의 그림에는 캡션을 달 수 없습니다", "Pictures in tables cannot have a caption"));
  const { sec, para } = picture ?? table!;
  const path = table ? table.path.map((step, index) => (index === table.path.length - 1 ? { ...step, cellIndex: CAPTION_CELL, cellParaIndex: 0 } : step)) : [{ controlIndex: picture!.ctl, cellIndex: 0, cellParaIndex: 0 }];
  const ctx = { t: "cell", sec, para, path } as const;
  const props = JSON.parse(table ? raw.getTablePropertiesByPath(sec, para, J(table.path)) : raw.getPictureProperties(sec, para, picture!.ctl)) as { hasCaption?: boolean };
  // The number stands in the place of the second space: "표  " and then the text.
  const lead = () => length(/^.{0,12}? {2}/.exec(doc.chars(ctx, 0).join(""))?.[0] ?? "");
  const old = props.hasCaption ? doc.chars(ctx, 0).slice(lead()).filter((char) => char !== OBJECT).join("").trim() : "";
  const text = textInput(old, { placeholder: L("예: 분기별 매출", "For example: sales by quarter") });
  let top = !!table;
  const place = segments<boolean>(top, [[true, L("위", "Above"), L("개체 위", "Above the object")], [false, L("아래", "Below"), L("개체 아래", "Below the object")]], (value) => { top = value; });
  const remove = props.hasCaption && check(L("캡션 지우기", "Remove the caption"), false);
  const name = L("캡션", "Caption");
  if (!(await dialog({ title: name, ok: L("확인", "OK"), body: h("div", {}, field(L("설명", "Text"), text, L("‘표 1’, ‘그림 1’처럼 번호가 앞에 저절로 붙습니다.", "A number such as “표 1” is put in front by itself.")), h("div", { class: "field" }, h("span", {}, L("자리", "Place")), place), remove) }))) return;
  const gone = !!remove && remove.querySelector("input")!.checked;
  editor.change(name, () => {
    done(table ? raw.setTablePropertiesByPath(sec, para, J(table.path), J(gone ? { hasCaption: false } : { hasCaption: true, captionDirection: top ? 2 : 3 }))
      : raw.setPictureProperties(sec, para, picture!.ctl, J(gone ? { hasCaption: false } : { hasCaption: true, captionDirection: top ? "Top" : "Bottom" })));
    if (gone) return;
    const from = lead();
    doc.remove({ ctx, a: { p: 0, o: from }, b: { p: 0, o: doc.paraLength(ctx, 0) } });
    if (text.value.trim()) doc.insert({ ctx, p: 0, o: from }, ` ${text.value.trim()}`);
  });
  if (picture) editor.selectObject(picture);
}

/** Makes the table of contents, or brings the one in the document up to date. */
export async function insertContents(editor: Editor) {
  const { doc } = editor;
  const label = L("차례 만들기", "Table of contents");
  const headings = doc.outline().filter(({ title }) => title.trim());
  if (!headings.length) return void dialog({ title: label, cancel: null, body: h("p", {}, L("제목이 없습니다. 도구 모음의 스타일에서 제목마다 ‘개요 1’, ‘개요 2’를 고른 뒤 다시 만들어 주세요.", "There are no headings. Give them the styles “개요 1”, “개요 2” in the toolbar first.")) });
  const old = findContents(doc);
  const title = textInput(old ? doc.raw.getTextRange(old.sec, old.from, 0, doc.raw.getParagraphLength(old.sec, old.from)) : L("차례", "Contents"));
  const deepest = Math.min(6, Math.max(...headings.map(({ level }) => level)));
  let levels = Math.min(3, deepest);
  const count = h("p", { class: "hint", role: "status" });
  const show = () => { const number = headings.filter(({ level }) => level <= levels).length; count.textContent = L(`제목 ${number}개가 들어갑니다.`, `${number} heading(s) will be listed.`); };
  show();
  const pick = choice(levels, Array.from({ length: deepest }, (_, index): [number, string] => [index + 1, L(`개요 ${index + 1}까지`, `Up to level ${index + 1}`)]), (value) => { levels = Number(value); show(); }, L("수준", "Levels"));
  const page = old ? null : check(L("차례 다음에 쪽 나누기", "Start a new page after it"), true);
  let front = true;
  const place = !old && h("div", { class: "field" }, h("span", {}, L("자리", "Place")), segments<boolean>(front, [[true, L("문서 맨 앞", "Start of the document"), L("문서의 첫 문단 앞", "In front of the first paragraph")], [false, L("커서 앞", "At the caret"), L("커서가 있는 문단 앞", "In front of the paragraph with the caret")]], (value) => { front = value; }));
  const hint = old ? L("문서에 있는 차례를 지금 제목과 쪽 번호로 바꿉니다.", "The contents in the document are brought up to date.") : L("제목이나 쪽이 바뀌면 이 명령을 다시 실행하세요. 차례가 새로 고쳐집니다.", "Run this again after headings or pages change, and the contents are brought up to date.");
  if (!(await dialog({ title: label, ok: old ? L("새로 고치기", "Update") : L("만들기", "Create"), body: h("div", {}, field(L("제목", "Title"), title), h("div", { class: "field" }, h("span", {}, L("수준", "Levels")), pick), place, page, count, h("p", { class: "hint" }, hint)) }))) return;
  editor.change(label, () => {
    const end = writeContents(doc, front ? { ctx: { t: "body", sec: 0 }, p: 0, o: 0 } : editor.caret, { title: title.value.trim() || L("차례", "Contents"), levels, newPage: !!page?.querySelector("input")!.checked });
    if (end) editor.select(old ? { ctx: { t: "body", sec: old.sec }, p: old.from, o: 0 } : end);
  });
}

// Document

export async function documentInfo(editor: Editor) {
  const { raw } = editor.doc;
  const old = JSON.parse(raw.getDocumentSummary()) as Record<string, string>;
  const inputs = { title: textInput(old.title), subject: textInput(old.subject), author: textInput(old.author), keywords: textInput(old.keywords), comments: h("textarea", { rows: 2, value: old.comments ?? "" }) };
  const text = (JSON.parse(raw.getTextFileUnicode() || '""') as string | { text?: string });
  const plain = typeof text === "string" ? text : text.text ?? "";
  const facts: [string, string][] = [
    [L("쪽", "Pages"), String(editor.doc.pageCount)], [L("구역", "Sections"), String(editor.doc.sectionCount)],
    [L("글자(공백 포함)", "Characters"), length(plain.replace(/[\r\n]/g, "")).toLocaleString()], [L("글자(공백 제외)", "Without spaces"), length(plain.replace(/\s/g, "")).toLocaleString()],
    [L("낱말", "Words"), plain.split(/\s+/).filter(Boolean).length.toLocaleString()], [L("원고지 200자", "200-character sheets"), String(Math.ceil(length(plain.replace(/[\r\n]/g, "")) / 200))],
  ];
  const ok = await dialog({
    title: L("문서 정보", "Document details"), wide: true,
    body: h("div", { class: "columns" }, h("div", {}, field(L("제목", "Title"), inputs.title), field(L("주제", "Subject"), inputs.subject), field(L("지은이", "Author"), inputs.author), field(L("키워드", "Keywords"), inputs.keywords), field(L("설명", "Comments"), inputs.comments)),
      h("dl", { class: "facts" }, ...facts.flatMap(([name, value]) => [h("dt", {}, name), h("dd", {}, value)]))),
  });
  if (!ok) return;
  const values = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]));
  if (Object.entries(values).some(([key, value]) => value !== (old[key] ?? ""))) editor.change(L("문서 정보", "Document details"), () => raw.setDocumentSummary(J(values)));
}

export async function askNewPassword(editor: Editor) {
  const one = textInput("", { type: "password", autocomplete: "new-password", minLength: 5 });
  const two = textInput("", { type: "password", autocomplete: "new-password" });
  const result = await dialog({
    title: L("문서 암호", "Document password"),
    body: h("div", {}, h("p", {}, editor.password ? L("비워 두면 암호를 없앱니다.", "Leave empty to remove the password.") : L("다음에 저장할 때부터 적용됩니다. 잊으면 되찾을 수 없습니다.", "It applies from the next save on. It cannot be recovered.")), field(L("새 암호 (5자 이상)", "New password (5 or more)"), one), field(L("다시 입력", "Repeat"), two)),
    read: () => {
      if (one.value === two.value) return { password: one.value || undefined };
      toast(L("두 암호가 다릅니다", "The passwords differ"), { kind: "error" });
      return undefined;
    },
  });
  if (!result) return;
  editor.password = result.password;
  editor.dirty = true;
  editor.emit("saved");
  toast(result.password ? L("저장하면 암호가 걸립니다", "The password applies when you save") : L("저장하면 암호가 없어집니다", "Saving removes the password"));
}
