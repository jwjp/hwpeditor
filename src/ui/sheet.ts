import { makeSection, type Model } from "../convert/model.ts";
import type { SheetKind } from "../convert/book.ts";
import type { Area, Book } from "../convert/from-xlsx.ts";
import { L } from "../i18n.ts";
import { h } from "../util.ts";
import { check, choice, dialog, field, segments, textInput } from "./kit.ts";

/** Asks which part of a workbook to take, and returns it as a table. `room` is the width for it in points, or null for a new page. */
export async function chooseSheet(bytes: Uint8Array, name: string, kind: SheetKind, room: number | null): Promise<Model | null> {
  const [{ areaName, MAX_CELLS, parseArea, sheetTable, shownOf, tooLong, usedArea }, { openBook }] = await Promise.all([import("../convert/from-xlsx.ts"), import("../convert/book.ts")]);
  const book: Book = await openBook(bytes, kind, name);
  let index = Math.max(0, book.hidden.indexOf(false)), look = !book.plain, header = true, area: Area | null = null;
  const place = textInput("", { spellcheck: false, autocomplete: "off", oninput: () => { area = parseArea(place.value); draw(); } });
  const preview = h("div", { class: "sheet-preview", tabindex: 0, role: "region", "aria-label": L("미리 보기", "Preview") }), note = h("p", { class: "hint", role: "status" });
  const size = () => { if (!area) return null; const { rows, cols } = area.r1 - area.r0 > 100_000 || area.c1 - area.c0 > 500 ? { rows: [], cols: [] } : shownOf(book.open(index), area); return { rows: rows.length, cols: cols.length, fits: rows.length * cols.length > 0 && rows.length * cols.length <= MAX_CELLS && cols.length <= 200, long: tooLong(book.open(index), area) }; };
  const draw = () => {
    const sheet = book.open(index), found = size();
    preview.replaceChildren();
    note.classList.toggle("error", !found?.fits);
    if (!area || !found) { note.textContent = place.value.trim() ? L("범위를 A1:D20처럼 적어 주세요.", "Write the range like A1:D20.") : L("이 시트에는 글이나 숫자가 없습니다.", "This sheet holds no text or numbers."); return; }
    if (!found.fits) { note.textContent = found.rows ? L(`한 번에 ${MAX_CELLS.toLocaleString()}칸까지 넣을 수 있습니다. 지금은 ${(found.rows * found.cols).toLocaleString()}칸입니다. 범위를 줄여 주세요.`, `Up to ${MAX_CELLS.toLocaleString()} cells fit at once. This range has ${(found.rows * found.cols).toLocaleString()}. Choose a smaller one.`) : L("범위가 너무 넓거나 숨긴 칸뿐입니다.", "The range is too large, or everything in it is hidden."); return; }
    if (found.long) { note.classList.add("error"); note.textContent = L("글이 너무 많습니다. 범위를 줄여 주세요.", "There is too much text. Choose a smaller range."); return; }
    const { rows, cols } = shownOf(sheet, area);
    const part = { ...area, r1: rows[Math.min(rows.length, 12) - 1], c1: cols[Math.min(cols.length, 10) - 1] };
    const table = sheetTable(sheet, part, { look, header, room: 100_000 });
    const lines = Array.from({ length: table.rows }, () => h("tr", {}));
    for (const cell of table.cells) {
      const [para] = cell.blocks, char = para?.kind === "para" ? para.char : null, value = cell.blocks.map((block) => (block.kind === "para" ? block.inlines.map((one) => (one.kind === "text" ? one.text : "")).join("") : "")).join("\n");
      const element = h(cell.header ? "th" : "td", { rowSpan: cell.rows, colSpan: cell.cols }, value.slice(0, 80));
      Object.assign(element.style, { textAlign: para?.kind === "para" ? para.align.toLowerCase() : "", background: cell.box.fill || "#ffffff", color: char?.color || "#191919", fontWeight: char?.bold ? "600" : "400", fontStyle: char?.italic ? "italic" : "" });
      lines[cell.row].append(element);
    }
    preview.append(h("table", {}, ...lines));
    const hidden = (area.r1 - area.r0 + 1 - found.rows) + (area.c1 - area.c0 + 1 - found.cols);
    note.textContent = [L(`${found.rows}줄 × ${found.cols}칸`, `${found.rows} rows × ${found.cols} columns`) + (table.rows < found.rows || table.cols < found.cols ? L(" (앞부분만 보입니다)", " (only the beginning is shown)") : ""),
      hidden && L(`숨긴 줄과 칸 ${hidden}개는 넣지 않습니다.`, `${hidden} hidden row(s) and column(s) are left out.`), sheet.empty && L(`계산된 값이 저장되지 않은 수식이 ${sheet.empty}개 있어 빈칸으로 들어갑니다. 엑셀에서 열고 저장하면 채워집니다.`, `${sheet.empty} formula(s) have no stored result and stay empty. Opening and saving the file in Excel fills them in.`),
      sheet.cut && L("시트가 길어서 앞의 20,000줄만 읽었습니다.", "The sheet is long, so only its first 20,000 rows were read.")].filter(Boolean).join(" · ");
  };
  const pick = (next: number) => { index = next; area = usedArea(book.open(index)); place.value = area ? areaName(area) : ""; draw(); };
  const looks = segments<boolean>(look, [[true, L("엑셀 모양", "As in Excel"), L("색, 테두리, 글자 크기를 그대로", "Keep colours, lines and sizes")], [false, L("깔끔한 표", "Plain table"), L("문서의 다른 표처럼", "Like the other tables of a document")]], (value) => { look = value; draw(); });
  const sheets = choice<number>(index, book.names.map((one, at): [number, string] => [at, book.hidden[at] ? L(`${one} (숨긴 시트)`, `${one} (hidden)`) : one]), pick);
  pick(index);
  const ok = await dialog({
    title: L("표로 가져오기", "Bring in as a table"), wide: true, ok: L("가져오기", "Bring in"), read: () => { const found = size(); return found?.fits && !found.long ? true : undefined; },
    body: h("div", {}, h("div", { class: "row" }, book.names.length > 1 && field(L("시트", "Sheet"), sheets), field(L("범위", "Range"), place)),
      !book.plain && h("div", { class: "field" }, h("span", {}, L("모양", "Look")), looks), check(L("첫 줄을 제목 줄로", "The first row is a header"), header, (on) => { header = on; draw(); }), preview, note, h("p", { class: "hint" }, `${kind === "xls" ? L("XLS와 XLSB에서는 색과 테두리를 옮기지 않습니다. ", "Colours and lines are not taken from XLS and XLSB files. ") : ""}${L("보이는 값이 글로 들어갑니다. 수식, 차트, 그림은 가져오지 않습니다.", "The values are added as text. Formulas, charts and pictures are not brought in.")}`)),
  });
  if (!ok || !area) return null;
  const sheet = book.open(index), width = shownOf(sheet, area).cols.reduce((sum, col) => sum + sheet.widths(col), 0);
  const section = makeSection();
  // A sheet that is wider than the page lies better on its side.
  if (room === null && width > (section.width - section.margin.left - section.margin.right) * 1.2) [section.width, section.height] = [section.height, section.width];
  section.blocks = [sheetTable(sheet, area, { look, header, room: room ?? section.width - section.margin.left - section.margin.right })];
  return { sections: [section], lists: new Map(), memos: [], lost: 0 };
}
