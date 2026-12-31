import type { Editor } from "../editor/editor.ts";
import type { PageView } from "../editor/view.ts";
import { done } from "../engine/doc.ts";
import type { ObjectRef } from "../engine/types.ts";
import { L } from "../i18n.ts";
import type { Files } from "../io/files.ts";
import { printDocument } from "../io/print.ts";
import * as dialogs from "./dialogs.ts";
import * as tools from "./tools.ts";
import type { IconName } from "./icons.ts";
import { toast, type MenuEntry } from "./kit.ts";

export interface Command { id: string; label: string; icon?: IconName; keys?: string; run: () => void; on?: () => boolean; off?: () => boolean; danger?: boolean }
export interface Shell {
  editor: Editor; view: PageView; files: Files;
  panel(name: string | null): void; inspector(show?: boolean): void; home(): void; palette(): void; shortcuts(): void; about(): void; theme(): void; darkPaper(): void;
  tab(name: string): void; findText(text: string): void;
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const J = JSON.stringify;

export type Commands = ReturnType<typeof makeCommands>;
export function makeCommands(shell: Shell) {
  const { editor, view, files } = shell;
  const all = new Map<string, Command>();
  const add = (id: string, label: string, run: () => void, more: Partial<Command> = {}) => all.set(id, { id, label, run, ...more });
  const locked = () => !editor.ready || editor.readOnly;
  const noTable = () => !editor.ready || !editor.table;
  const noBlock = () => !editor.block;
  const noObject = () => !editor.object || editor.object.type === "table";

  add("new", L("새 문서", "New document"), shell.home, { icon: "file", keys: "Alt+N" });
  add("open", L("열기", "Open"), () => void files.pick(), { icon: "open", keys: "Mod+O" });
  add("save", L("저장", "Save"), () => void files.save(), { icon: "save", keys: "Mod+S" });
  add("save-hwpx", L("HWPX로 저장", "Save as HWPX"), () => void files.save("hwpx"), { icon: "drop" });
  add("save-hwp", L("HWP로 저장", "Save as HWP"), () => void files.save("hwp"), { icon: "drop" });
  add("print", L("인쇄, PDF로 저장", "Print or save as PDF"), () => void printDocument(editor), { icon: "print", keys: "Mod+P" });
  add("export-docx", L("워드(DOCX)로 저장", "Save as Word (DOCX)"), () => void tools.exportAs(editor, "docx"), { icon: "drop", off: locked });
  add("export-md", L("마크다운으로 저장", "Save as Markdown"), () => void tools.exportAs(editor, "md"), { icon: "drop", off: locked });
  add("export-png", L("그림(PNG)으로 저장", "Save as pictures (PNG)"), () => void tools.exportImages(editor, files, view.page), { icon: "image", off: () => !editor.ready });
  add("compare", L("다른 문서와 비교", "Compare with another document"), () => tools.compare(editor, files, shell.findText), { icon: "columns" });
  add("privacy", L("개인정보 가리기", "Hide personal data"), () => void tools.hidePersonal(editor), { icon: "eye", off: locked });
  add("official", L("공문서 점검", "Check official document"), () => void tools.officialCheck(editor), { icon: "outline", off: locked });
  add("spell", L("맞춤법 검사", "Check spelling"), () => shell.panel("spell"), { icon: "spell", keys: "F8" });
  add("info", L("문서 정보, 글자 수", "Details and word count"), () => void dialogs.documentInfo(editor), { icon: "help" });
  add("password", L("문서 암호", "Document password"), () => void dialogs.askNewPassword(editor).then(() => files.keepDraft()), { icon: "lock" });

  add("undo", L("실행 취소", "Undo"), () => editor.undo(), { icon: "undo", keys: "Mod+Z", off: () => !editor.canUndo });
  add("redo", L("다시 실행", "Redo"), () => editor.redo(), { icon: "redo", keys: "Mod+Shift+Z", off: () => !editor.canRedo });
  const clip = (kind: "copy" | "cut") => () => { view.focus(); document.execCommand(kind); };
  add("cut", L("오려 두기", "Cut"), clip("cut"), { keys: "Mod+X" });
  add("copy", L("복사", "Copy"), clip("copy"), { keys: "Mod+C" });
  add("paste", L("붙이기", "Paste"), () => void pasteFromMenu(editor, view), { keys: "Mod+V" });
  add("paste-text", L("글자만 붙이기", "Paste text only"), () => void pasteFromMenu(editor, view, true), { keys: "Mod+Shift+V", off: locked });
  add("select-all", L("모두 고르기", "Select all"), () => editor.selectAll(), { keys: "Mod+A" });
  add("find", L("찾기, 바꾸기", "Find and replace"), () => shell.panel("find"), { icon: "search", keys: "Mod+F" });
  add("paint", L("모양 복사", "Copy format"), () => (editor.painter ? ((editor.painter = null), editor.emit("selection")) : editor.pickFormat()), { icon: "brush", keys: "Alt+C", on: () => !!editor.painter });
  add("clear-format", L("서식 지우기", "Clear formatting"), () => editor.clearFormat(), { keys: "Mod+\\" });

  add("bold", L("진하게", "Bold"), () => editor.toggle("bold"), { icon: "bold", keys: "Mod+B", on: () => !!editor.charProps.bold });
  add("italic", L("기울임", "Italic"), () => editor.toggle("italic"), { icon: "italic", keys: "Mod+I", on: () => !!editor.charProps.italic });
  add("underline", L("밑줄", "Underline"), () => editor.toggle("underline"), { icon: "underline", keys: "Mod+U", on: () => !!editor.charProps.underline });
  add("strike", L("취소선", "Strikethrough"), () => editor.toggle("strikethrough"), { icon: "strike", keys: "Mod+Shift+X", on: () => !!editor.charProps.strikethrough });
  add("sup", L("위 첨자", "Superscript"), () => editor.toggle("superscript"), { icon: "sup", on: () => !!editor.charProps.superscript });
  add("sub", L("아래 첨자", "Subscript"), () => editor.toggle("subscript"), { icon: "sub", on: () => !!editor.charProps.subscript });
  const size = (delta: number) => () => editor.formatChars({ fontSize: Math.max(100, (editor.charProps.fontSize ?? 1000) + delta * 100) });
  add("bigger", L("글자 크게", "Larger text"), size(1), { keys: "Mod+]" });
  add("smaller", L("글자 작게", "Smaller text"), size(-1), { keys: "Mod+[" });

  for (const [id, label, icon, keys] of [["justify", L("양쪽 정렬", "Justify"), "justify", "Mod+Shift+M"], ["left", L("왼쪽 정렬", "Align left"), "left", "Mod+Shift+L"], ["center", L("가운데 정렬", "Center"), "center", "Mod+Shift+C"], ["right", L("오른쪽 정렬", "Align right"), "right", "Mod+Shift+R"], ["distribute", L("배분 정렬", "Distribute"), "distribute", undefined]] as const) {
    add(id, label, () => editor.formatParas({ alignment: id }), { icon, keys, on: () => editor.paraProps.alignment === id });
  }
  add("bullets", L("글머리표", "Bulleted list"), () => editor.list("Bullet"), { icon: "bullets", on: () => editor.paraProps.headType === "Bullet" });
  add("numbers", L("문단 번호", "Numbered list"), () => editor.list("Number"), { icon: "numbers", on: () => editor.paraProps.headType === "Number" });
  add("indent", L("들여쓰기", "Increase indent"), () => editor.indent(1), { icon: "indent" });
  add("outdent", L("내어쓰기", "Decrease indent"), () => editor.indent(-1), { icon: "outdent" });

  add("insert-table", L("표", "Table"), () => dialogs.insertTable(editor, 3, 3), { icon: "table" });
  add("insert-document", L("다른 문서", "Another document"), () => tools.insertDocument(editor, files), { icon: "file", off: locked });
  add("insert-markdown", L("마크다운", "Markdown"), () => void tools.insertMarkdown(editor, files), { icon: "memo", off: locked });
  add("insert-sheet", L("엑셀, CSV 표", "Excel or CSV table"), () => tools.insertSheet(editor, files), { icon: "table", off: locked });
  add("contents", L("차례", "Table of contents"), () => void dialogs.insertContents(editor), { icon: "outline", off: locked });
  add("caption", L("캡션", "Caption"), () => void dialogs.editCaption(editor), { icon: "textbox", off: () => locked() || (!editor.table && editor.object?.type !== "image") });
  add("insert-image", L("그림", "Picture"), () => dialogs.pickImages(editor), { icon: "image" });
  for (const [kind, label] of [["textbox", L("글상자", "Text box")], ["rectangle", L("사각형", "Rectangle")], ["roundrect", L("둥근 사각형", "Rounded rectangle")], ["ellipse", L("타원", "Ellipse")], ["line", L("선", "Line")], ["arrow", L("화살표", "Arrow")]] as const) {
    add(`insert-${kind}`, label, () => dialogs.insertShape(editor, view, kind), { icon: kind === "textbox" ? "textbox" : "shape" });
  }
  add("link", L("링크", "Link"), () => void dialogs.editLink(editor), { icon: "link", keys: "Mod+K" });
  add("equation", L("수식", "Equation"), () => void dialogs.editEquation(editor, null), { icon: "equation" });
  add("footnote", L("각주", "Footnote"), () => void dialogs.insertNote(editor, false), { icon: "footnote" });
  add("edit-note", L("표 안의 각주 고치기", "Edit note in table"), () => { const note = editor.doc.cellNoteAt(editor.caret); if (note) void dialogs.editCellNote(editor, note); }, { icon: "footnote", off: () => locked() || !editor.doc.cellNoteAt(editor.caret) });
  add("endnote", L("미주", "Endnote"), () => void dialogs.insertNote(editor, true), { icon: "footnote" });
  add("memo", L("메모", "Note"), () => void dialogs.insertMemo(editor).then((added) => { if (added) shell.panel("memos"); }), { icon: "memo", keys: "Mod+Alt+M" });
  add("bookmark", L("책갈피", "Bookmark"), () => void dialogs.insertBookmark(editor), { icon: "bookmark" });
  add("field", L("누름틀", "Form field"), () => void dialogs.insertField(editor), { icon: "field" });
  add("overlap", L("글자 겹치기", "Combine characters"), () => void dialogs.insertCompose(editor, "overlap"));
  add("ruby", L("덧말", "Ruby text"), () => void dialogs.insertCompose(editor, "ruby"));
  add("date", L("오늘 날짜", "Today's date"), () => editor.type(new Date().toLocaleDateString(L("ko-KR", "en-US"), { year: "numeric", month: "long", day: "numeric", weekday: "long" })));

  const breakAt = (label: string, run: (sec: number, p: number, o: number) => string) => () => {
    const { ctx, p, o } = editor.caret;
    if (ctx.t !== "body") return;
    editor.change(label, () => {
      const result = done(run(ctx.sec, p, o)) as { section?: number; paraIdx?: number; para?: number };
      editor.select({ ctx: { t: "body", sec: result.section ?? ctx.sec }, p: result.paraIdx ?? result.para ?? p, o: 0 });
    });
  };
  const notBody = () => !editor.ready || editor.ctx.t !== "body";
  add("page-break", L("쪽 나누기", "Page break"), breakAt(L("쪽 나누기", "Page break"), (sec, p, o) => editor.doc.raw.insertPageBreak(sec, p, o)), { icon: "page", keys: "Mod+Enter", off: notBody });
  add("column-break", L("단 나누기", "Column break"), breakAt(L("단 나누기", "Column break"), (sec, p, o) => editor.doc.raw.insertColumnBreak(sec, p, o)), { icon: "columns", keys: "Mod+Shift+Enter", off: notBody });
  add("section-break", L("구역 나누기", "Section break"), breakAt(L("구역 나누기", "Section break"), (sec, p, o) => editor.doc.raw.splitSection(sec, p, o)), { off: notBody });
  add("header", L("머리말", "Header"), () => view.enterBand(view.page, true), { icon: "header" });
  add("footer", L("꼬리말", "Footer"), () => view.enterBand(view.page, false), { icon: "header" });
  add("page-setup", L("편집 용지, 단, 쪽 번호", "Page setup"), () => { shell.inspector(true); shell.tab("page"); }, { icon: "page", keys: "F7" });

  const table = (id: string, label: string, run: (path: string, cell: { row: number; col: number; r1: number; c1: number }) => unknown, more: Partial<Command> = {}) => add(id, label, () => {
    const at = editor.table;
    if (!at) return;
    const one = editor.doc.cells(at).find(({ cellIdx }) => cellIdx === Math.max(0, at.cell))!;
    const { r0: row, c0: col, r1, c1 } = editor.block ?? { r0: one.row, c0: one.col, r1: one.row + one.rowSpan - 1, c1: one.col + one.colSpan - 1 };
    editor.change(label, () => { run(J(at.path), { row, col, r1, c1 }); });
  }, { off: noTable, ...more });
  const at = () => { const { sec, para } = editor.table!; return [sec, para] as const; };
  table("row-above", L("위에 줄 추가", "Insert row above"), (path, { row }) => editor.doc.raw.insertTableRowByPath(...at(), path, row, false));
  table("row-below", L("아래에 줄 추가", "Insert row below"), (path, { r1 }) => editor.doc.raw.insertTableRowByPath(...at(), path, r1, true), { icon: "rowBelow", keys: "Mod+Alt+Down" });
  table("col-left", L("왼쪽에 칸 추가", "Insert column left"), (path, { col }) => editor.doc.raw.insertTableColumnByPath(...at(), path, col, false));
  table("col-right", L("오른쪽에 칸 추가", "Insert column right"), (path, { c1 }) => editor.doc.raw.insertTableColumnByPath(...at(), path, c1, true), { icon: "colRight", keys: "Mod+Alt+Right" });
  // The caret may stand in what is removed, so it moves to the first cell.
  const toFirst = () => editor.select({ ctx: editor.doc.cellCtx(editor.table!, 0), p: 0, o: 0 });
  const wholeTable = () => {
    const { rowCount, colCount } = editor.doc.dimensions(editor.table!);
    return { rowCount, colCount };
  };
  const removeTable = () => {
    const { sec, para, path } = editor.table!;
    editor.doc.removeObject({ type: "table", sec, para, path: path.slice(0, -1), ctl: path[path.length - 1].controlIndex } as ObjectRef);
    editor.select({ ctx: { t: "body", sec }, p: Math.min(para, editor.doc.paraCount({ t: "body", sec }) - 1), o: 0 });
  };
  table("row-delete", L("줄 지우기", "Delete rows"), (path, { row, r1 }) => {
    if (r1 - row + 1 >= wholeTable().rowCount) return removeTable();
    const place = at();
    toFirst();
    for (let index = r1; index >= row; index--) editor.doc.raw.deleteTableRowByPath(...place, path, index);
  }, { icon: "rowDelete" });
  table("col-delete", L("칸 지우기", "Delete columns"), (path, { col, c1 }) => {
    if (c1 - col + 1 >= wholeTable().colCount) return removeTable();
    const place = at();
    toFirst();
    for (let index = c1; index >= col; index--) editor.doc.raw.deleteTableColumnByPath(...place, path, index);
  }, { icon: "colDelete" });
  table("table-delete", L("표 지우기", "Delete table"), removeTable, { icon: "trash", danger: true });
  table("merge", L("셀 합치기", "Merge cells"), (path, { row, col, r1, c1 }) => {
    const ref = editor.table!;
    editor.doc.raw.mergeTableCellsByPath(...at(), path, row, col, r1, c1);
    const cell = editor.doc.cells(ref).find((one) => one.row === row && one.col === col);
    if (cell) editor.select({ ctx: editor.doc.cellCtx(ref, cell.cellIdx), p: 0, o: 0 });
  }, { icon: "merge", off: noBlock });
  add("split", L("셀 나누기", "Split cells"), () => void dialogs.splitCells(editor), { icon: "split", off: noTable });
  table("same-width", L("칸 너비 같게", "Equal column widths"), (path, { row, col, r1, c1 }) => editor.doc.raw.equalizeTableCellSizesByPath(...at(), path, row, col, r1, c1, "width"), { off: noBlock });
  table("same-height", L("줄 높이 같게", "Equal row heights"), (path, { row, col, r1, c1 }) => editor.doc.raw.equalizeTableCellSizesByPath(...at(), path, row, col, r1, c1, "height"), { off: noBlock });
  add("transpose", L("줄과 칸 바꾸기", "Swap rows and columns"), () => {
    const table = editor.table!;
    if (table.path.length > 1) return toast(L("표 안의 표에서는 쓸 수 없습니다", "This does not work in nested tables"));
    editor.change(L("줄과 칸 바꾸기", "Swap rows and columns"), () => {
      done(editor.doc.raw.transposeTableCellsInPlace(table.sec, table.para, table.path[0].controlIndex));
      editor.select({ ctx: editor.doc.cellCtx(table, 0), p: 0, o: 0 });
    });
  }, { off: noTable });
  add("to-table", L("글을 표로 바꾸기", "Turn text into a table"), () => void tools.textToTable(editor), { icon: "table", off: () => locked() || (editor.ctx.t !== "body" && editor.ctx.t !== "cell") });
  add("redraw-chart", L("차트 다시 그리기", "Draw chart again"), () => void tools.redrawChart(editor), { icon: "chart", off: () => locked() || !tools.isChart(editor) });
  add("chart", L("표로 차트 만들기", "Make a chart from the table"), () => void tools.tableChart(editor), { icon: "chart", off: noTable });
  add("formula", L("계산식", "Formula"), () => void dialogs.tableFormula(editor), { icon: "formula", off: noTable });

  const order = (id: string, label: string, operation: string, icon?: IconName) => add(id, label, () => {
    const object = editor.object!;
    editor.change(label, () => editor.doc.raw.changeShapeZOrder(object.sec, object.para, object.ctl, operation));
    editor.selectObject(object);
  }, { icon, off: () => noObject() || editor.object!.path.length > 0 || editor.object!.type === "equation" });
  order("to-front", L("맨 앞으로", "Bring to front"), "front", "front");
  order("to-back", L("맨 뒤로", "Send to back"), "back", "back");
  add("delete-object", L("개체 지우기", "Delete object"), () => editor.removeSelection(), { icon: "trash", danger: true, off: () => !editor.object });

  add("zoom-in", L("크게 보기", "Zoom in"), () => view.setZoom(view.zoom * 1.1), { icon: "plus", keys: "Mod+=" });
  add("zoom-out", L("작게 보기", "Zoom out"), () => view.setZoom(view.zoom / 1.1), { icon: "minus", keys: "Mod+-" });
  add("zoom-100", L("실제 크기", "Actual size"), () => view.setZoom(1), { keys: "Mod+0" });
  add("fit-width", L("폭 맞춤", "Fit width"), () => view.setFit("width"), { on: () => view.fit === "width" });
  add("fit-page", L("쪽 맞춤", "Fit page"), () => view.setFit("page"), { on: () => view.fit === "page" });
  let marks = false, codes = false;
  add("marks", L("문단 부호", "Paragraph marks"), () => { editor.doc.raw.setShowParagraphMarks((marks = !marks)); view.redraw(); }, { on: () => marks });
  add("codes", L("조판 부호", "Control codes"), () => { editor.doc.raw.setShowControlCodes((codes = !codes)); view.redraw(); }, { on: () => codes });
  add("pages", L("쪽 미리보기", "Page thumbnails"), () => shell.panel("pages"), { icon: "grid" });
  add("outline", L("개요", "Outline"), () => shell.panel("outline"), { icon: "outline" });
  add("form", L("양식 채우기", "Fill in form"), () => shell.panel("form"), { icon: "field" });
  add("memos", L("메모 목록", "Notes"), () => shell.panel("memos"), { icon: "memo" });
  add("inspector", L("속성 창", "Properties"), () => shell.inspector(), { icon: "panel", keys: "Alt+P" });
  add("theme", L("밝은 화면, 어두운 화면", "Light or dark theme"), shell.theme, { icon: "moon" });
  add("dark-paper", L("어두운 종이", "Dark paper"), shell.darkPaper);
  add("palette", L("명령 찾기", "Search commands"), shell.palette, { icon: "search", keys: "Mod+Shift+P" });
  add("shortcuts", L("단축키", "Keyboard shortcuts"), shell.shortcuts, { icon: "help", keys: "F1" });
  add("about", L("한펜 정보", "About Hanpen"), shell.about);

  const state = (test?: () => boolean) => { try { return !!test?.(); } catch { return false; } };
  const get = (id: string) => all.get(id)!;
  const entry = (id: string): MenuEntry => {
    if (id === "-") return "-";
    const command = get(id);
    return { label: command.label, icon: command.icon, keys: command.keys && keyLabel(command.keys), run: command.run, checked: command.on ? state(command.on) : undefined, disabled: state(command.off), danger: command.danger };
  };
  const menus: [string, string[]][] = [
    [L("파일", "File"), ["new", "open", "-", "save", "save-hwpx", "save-hwp", "export-docx", "export-md", "export-png", "-", "print", "-", "info", "password"]],
    [L("편집", "Edit"), ["undo", "redo", "-", "cut", "copy", "paste", "paste-text", "select-all", "-", "find", "-", "paint", "clear-format"]],
    [L("보기", "View"), ["pages", "outline", "form", "memos", "inspector", "-", "zoom-in", "zoom-out", "zoom-100", "fit-width", "fit-page", "-", "marks", "codes", "-", "theme", "dark-paper"]],
    [L("넣기", "Insert"), ["insert-table", "insert-image", "insert-textbox", "insert-rectangle", "insert-roundrect", "insert-ellipse", "insert-line", "insert-arrow", "-", "link", "equation", "footnote", "endnote", "edit-note", "memo", "bookmark", "field", "-", "contents", "caption", "insert-document", "insert-sheet", "insert-markdown", "-", "overlap", "ruby", "date"]],
    [L("서식", "Format"), ["bold", "italic", "underline", "strike", "sup", "sub", "-", "bigger", "smaller", "-", "justify", "left", "center", "right", "distribute", "-", "bullets", "numbers", "indent", "outdent"]],
    [L("쪽", "Page"), ["page-setup", "-", "header", "footer", "-", "page-break", "column-break", "section-break"]],
    [L("표", "Table"), ["insert-table", "-", "row-above", "row-below", "col-left", "col-right", "-", "row-delete", "col-delete", "table-delete", "-", "merge", "split", "same-width", "same-height", "-", "caption", "transpose", "to-table", "formula", "chart", "redraw-chart"]],
    [L("도구", "Tools"), ["spell", "official", "privacy", "compare"]],
    [L("도움말", "Help"), ["palette", "shortcuts", "-", "about"]],
  ];
  const context = (): MenuEntry[] => {
    const ids = ["cut", "copy", "paste", "-"];
    if (editor.object && editor.object.type !== "table") ids.push(...(editor.object.type === "image" ? [...(tools.isChart(editor) ? ["redraw-chart"] : []), "caption", "-"] : []), "to-front", "to-back", "-", "delete-object");
    else if (editor.table) ids.push(...(state(get("edit-note").off) ? [] : ["edit-note", "-"]), "row-above", "row-below", "col-left", "col-right", "-", "row-delete", "col-delete", "-", "merge", "split", "caption", "formula", "chart", "-", "table-delete");
    else ids.push("link", "memo", "bookmark", "-", "select-all");
    return ids.map(entry);
  };

  const byKey = new Map<string, Command>();
  for (const command of all.values()) if (command.keys && !["cut", "copy", "paste", "paste-text"].includes(command.id)) byKey.set(command.keys.toLowerCase(), command);
  byKey.set("mod+y", get("redo"));
  byKey.set("mod+h", get("find"));
  const onKey = (event: KeyboardEvent): boolean => {
    // Physical keys, so that shortcuts work while the Korean layout is on.
    const code = /^Key([A-Z])$/.exec(event.code)?.[1] ?? /^Digit(\d)$/.exec(event.code)?.[1] ?? ({ BracketLeft: "[", BracketRight: "]", Backslash: "\\", Equal: "=", Minus: "-", NumpadAdd: "=", NumpadSubtract: "-", ArrowDown: "Down", ArrowRight: "Right" } as Record<string, string>)[event.code] ?? event.key;
    const mod = isMac ? event.metaKey : event.ctrlKey;
    const command = byKey.get(`${mod ? "mod+" : ""}${event.altKey ? "alt+" : ""}${event.shiftKey ? "shift+" : ""}${code.toLowerCase()}`);
    if (!command || (!mod && !event.altKey && !/^F\d+$/.test(code))) return false;
    if (!state(command.off)) command.run();
    return true;
  };
  return { all, get, state, entry, menus, context, onKey };
}

export const keyLabel = (keys: string) => (isMac
  ? keys.replace("Mod+", "⌘").replace("Shift+", "⇧").replace("Alt+", "⌥")
  : keys.replace("Mod", "Ctrl")).replace("Down", "↓").replace("Right", "→");

async function pasteFromMenu(editor: Editor, view: PageView, plain = false) {
  view.focus();
  try {
    const items = await navigator.clipboard.read();
    let text = "", html = "";
    const images: File[] = [];
    for (const item of items) {
      for (const type of item.types) {
        const blob = await item.getType(type);
        if (type === "text/plain") text = await blob.text();
        else if (type === "text/html") html = await blob.text();
        else if (type.startsWith("image/")) images.push(new File([blob], "image.png", { type }));
      }
    }
    if (images.length && !text && !plain) await dialogs.insertImages(editor, images, null);
    else editor.paste(text, html, plain);
  } catch {
    // Without permission only what was copied here is known.
    editor.paste(editor.clip && "text" in editor.clip ? editor.clip.text : "", "", plain);
  }
}
