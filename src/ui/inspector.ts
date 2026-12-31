import type { Editor } from "../editor/editor.ts";
import type { PageView } from "../editor/view.ts";
import { done } from "../engine/doc.ts";
import type { CharProps, Line, ObjectRef, ParaProps } from "../engine/types.ts";
import { L } from "../i18n.ts";
import { colorToHex, h, hexToColor, huToMm, mmToHu } from "../util.ts";
import { isChart, redrawChart } from "./tools.ts";
import { check, choice, colorButton, field, home, numberInput, segments } from "./kit.ts";

const J = JSON.stringify;
const LINES: [number, string][] = [[0, L("없음", "None")], [1, L("실선", "Solid")], [2, L("파선", "Dashed")], [3, L("점선", "Dotted")], [8, L("이중선", "Double")]];
const WIDTHS: [number, string][] = [[0, "0.1 mm"], [1, "0.12 mm"], [3, "0.2 mm"], [6, "0.4 mm"], [8, "0.6 mm"], [10, "1 mm"], [12, "2 mm"]];
const nearest = (value: number, options: [number, string][]) => options.reduce((best, [key]) => (Math.abs(key - value) < Math.abs(best - value) ? key : best), options[0][0]);
const group = (title: string, ...children: (Node | false | null | undefined)[]) => h("section", {}, h("h3", {}, title), ...children);
const pair = (...children: HTMLElement[]) => h("div", { class: "row" }, ...children);

export class Inspector {
  readonly element = h("aside", { class: "inspector", "aria-label": L("속성", "Properties") });
  private tab = "text";
  private lastSubject = "";
  private line: Line = { type: 1, width: 1, color: "#000000" };
  private editor: Editor;
  private view: PageView;
  constructor(editor: Editor, view: PageView) {
    this.editor = editor;
    this.view = view;
    // After a click the keyboard belongs to the text again. People who came here with the keyboard stay.
    this.element.addEventListener("click", (event) => {
      if (event.detail > 0 && (event.target as Element).closest(".segments button, .tabs button, .check")) home.focus();
    });
    this.element.addEventListener("keydown", (event) => {
      if (event.key === "Escape" || (event.key === "Enter" && (event.target as Element).matches("input:not([type=checkbox])"))) setTimeout(() => home.focus());
    });
  }

  show(tab: string) { this.tab = tab; this.render(); }

  render() {
    const { editor } = this;
    if (!editor.ready || this.element.hidden) return;
    // A field that is being typed in stays as it is.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && this.element.contains(active) && active.type === "number" && active.matches(":focus") && active.value !== active.defaultValue) return;
    const object = editor.object && editor.object.type !== "table" ? editor.object : null;
    const subject = object ? "object" : editor.table ? "table" : "";
    if (subject !== this.lastSubject) {
      if (subject === "object") this.tab = "object";
      else if (this.tab === "object" || (this.tab === "table" && !subject)) this.tab = "text";
      this.lastSubject = subject;
    }
    const tabs: [string, string][] = object ? [["object", L("개체", "Object")]] : [["text", L("글자", "Text")], ["para", L("문단", "Paragraph")]];
    if (subject === "table") tabs.push(["table", L("표", "Table")]);
    tabs.push(["page", L("쪽", "Page")]);
    if (!tabs.some(([key]) => key === this.tab)) this.tab = tabs[0][0];
    const top = this.element.querySelector(".fields")?.scrollTop ?? 0;
    const fields = h("div", { class: "fields" });
    try {
      fields.append(...(this.tab === "text" ? this.text() : this.tab === "para" ? this.para() : this.tab === "table" ? this.table() : this.tab === "object" && object ? this.object(object) : this.page()).filter((node): node is HTMLElement => !!node));
    } catch (error) {
      console.warn(error);
    }
    this.element.replaceChildren(h("div", { class: "tabs", role: "tablist" }, ...tabs.map(([key, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(key === this.tab), onclick: () => this.show(key) }, label))), fields);
    fields.scrollTop = top;
  }

  private text() {
    const { editor } = this;
    const props = editor.charProps;
    const set = (change: CharProps) => editor.formatChars(change);
    const all = (value: number) => Array<number>(7).fill(value);
    return [
      group(L("글자 폭과 간격", "Width and spacing"), pair(
        field(L("장평", "Width"), numberInput(props.ratios?.[0] ?? 100, { min: 50, max: 200, step: 1, unit: "%", onchange: (value) => set({ ratios: all(value) }) })),
        field(L("자간", "Spacing"), numberInput(props.spacings?.[0] ?? 0, { min: -50, max: 50, step: 1, unit: "%", onchange: (value) => set({ spacings: all(value) }) }))),
      pair(
        field(L("상대 크기", "Relative size"), numberInput(props.relativeSizes?.[0] ?? 100, { min: 10, max: 250, step: 1, unit: "%", onchange: (value) => set({ relativeSizes: all(value) }) })),
        field(L("글자 위치", "Position"), numberInput(props.charOffsets?.[0] ?? 0, { min: -100, max: 100, step: 1, unit: "%", onchange: (value) => set({ charOffsets: all(value) }) })))),
      group(L("색", "Colors"), pair(
        field(L("글자", "Text"), colorButton(props.textColor, L("글자 색", "Text color"), null, (color) => set({ textColor: color! }))),
        field(L("음영", "Shade"), colorButton(props.shadeColor === "#ffffff" ? undefined : props.shadeColor, L("음영 색", "Shade color"), L("없음", "None"), (color) => set({ shadeColor: color ?? "#ffffff" }))),
        field(L("밑줄", "Underline"), colorButton(props.underlineColor, L("밑줄 색", "Underline color"), null, (color) => set({ underlineColor: color! }))))),
      group(L("꾸미기", "Effects"),
        field(L("밑줄 위치", "Underline"), segments(props.underline ? props.underlineType : "None", [["None", L("없음", "None"), L("밑줄 없음", "No underline")], ["Bottom", L("아래", "Below"), L("아래 줄", "Line below")], ["Top", L("위", "Above"), L("위 줄", "Line above")]] as [string, string, string][], (underlineType) => set({ underlineType, underline: underlineType !== "None" }))),
        field(L("강조점", "Emphasis"), segments(props.emphasisDot ?? 0, [[0, "–", L("없음", "None")], [1, "●", L("검은 점", "Dot")], [2, "○", L("흰 점", "Circle")], [3, "ˇ", L("갈매기", "Caron")], [4, "˜", L("물결", "Tilde")]], (emphasisDot) => set({ emphasisDot }))),
        h("div", { class: "checks" },
          check(L("그림자", "Shadow"), !!props.shadowType, (on) => set({ shadowType: on ? 1 : 0 })), check(L("외곽선", "Outline"), !!props.outlineType, (on) => set({ outlineType: on ? 1 : 0 })),
          check(L("양각", "Emboss"), !!props.emboss, (on) => set({ emboss: on, engrave: false })), check(L("음각", "Engrave"), !!props.engrave, (on) => set({ engrave: on, emboss: false })), check(L("커닝", "Kerning"), !!props.kerning, (on) => set({ kerning: on })))),
    ];
  }

  private para() {
    const { editor } = this;
    const props = editor.paraProps;
    const set = (change: ParaProps) => editor.formatParas(change);
    // Indents are stored doubled, in the units that the engine takes back.
    const pt = (raw: number | undefined) => (raw ?? 0) / 200;
    const size = (label: string, key: keyof ParaProps, raw: number | undefined, min = 0) => field(label, numberInput(pt(raw), { min, max: 1000, step: 1, unit: "pt", onchange: (value) => set({ [key]: Math.round(value * 200) }) }));
    const kind = props.lineSpacingType ?? "Percent";
    const indent = pt(props.indentRaw);
    const border = (["borderTop", "borderBottom", "borderLeft", "borderRight"] as const).filter((key) => (props[key]?.type ?? 0) > 0);
    return [
      group(L("줄 간격", "Line spacing"), pair(
        choice(kind, [["Percent", L("글자에 따라", "Relative")], ["Fixed", L("고정값", "Fixed")], ["SpaceOnly", L("여백만", "Between")], ["Minimum", L("최소", "At least")]], (lineSpacingType) => set({ lineSpacingType, lineSpacing: lineSpacingType === "Percent" ? 160 : 3200 }), L("줄 간격 종류", "Kind of line spacing")),
        kind === "Percent" ? numberInput(props.lineSpacing ?? 160, { min: 10, max: 500, step: 10, unit: "%", label: L("줄 간격", "Line spacing"), onchange: (lineSpacing) => set({ lineSpacing, lineSpacingType: kind }) })
          : numberInput((props.lineSpacing ?? 0) / 200, { min: 0, max: 500, step: 1, unit: "pt", label: L("줄 간격", "Line spacing"), onchange: (value) => set({ lineSpacing: Math.round(value * 200), lineSpacingType: kind }) }))),
      group(L("여백", "Margins"), pair(size(L("왼쪽", "Left"), "marginLeft", props.marginLeftRaw), size(L("오른쪽", "Right"), "marginRight", props.marginRightRaw)),
        pair(size(L("문단 위", "Before"), "spacingBefore", props.spacingBeforeRaw), size(L("문단 아래", "After"), "spacingAfter", props.spacingAfterRaw)),
        pair(field(L("첫 줄", "First line"), choice(indent > 0 ? "in" : indent < 0 ? "out" : "no", [["no", L("보통", "Normal")], ["in", L("들여쓰기", "Indent")], ["out", L("내어쓰기", "Hanging")]], (to) => set({ indent: to === "no" ? 0 : to === "in" ? 2000 : -2000 }))), size(L("값", "By"), "indent", props.indentRaw, -1000))),
      group(L("테두리와 배경", "Border and fill"),
        field(L("테두리", "Border"), segments(border.length === 4 ? "all" : border.length === 1 && border[0] === "borderBottom" ? "bottom" : border.length ? "" : "none", [["none", L("없음", "None"), L("테두리 없음", "No border")], ["bottom", L("아래", "Bottom"), L("아래 테두리", "Bottom border")], ["all", L("모두", "All"), L("모든 테두리", "All borders")]] as [string, string, string][], (to) => {
          const line = { type: 1, width: 1, color: "#000000" }, none = { type: 0, width: 0, color: "#000000" };
          set({ borderTop: to === "all" ? line : none, borderLeft: to === "all" ? line : none, borderRight: to === "all" ? line : none, borderBottom: to === "none" ? none : line });
        })),
        field(L("배경", "Fill"), colorButton(props.fillType === "solid" ? props.fillColor : undefined, L("배경색", "Fill color"), L("없음", "None"), (color) => set({ fillType: color ? "solid" : "none", fillColor: color ?? "#ffffff" })))),
      group(L("줄과 쪽 나눔", "Breaks"),
        field(L("한글 줄 나눔", "Korean line breaks"), segments(props.koreanBreakUnit ?? 0, [[0, L("어절", "Words"), L("어절 단위", "By word")], [1, L("글자", "Characters"), L("글자 단위", "By character")]], (koreanBreakUnit) => set({ koreanBreakUnit }))),
        h("div", { class: "checks" }, check(L("다음 문단과 함께", "Keep with next"), !!props.keepWithNext, (keepWithNext) => set({ keepWithNext })), check(L("문단 보호", "Keep lines together"), !!props.keepLines, (keepLines) => set({ keepLines })), check(L("외톨이줄 보호", "Avoid single lines"), !!props.widowOrphan, (widowOrphan) => set({ widowOrphan })), check(L("쪽 앞에서 시작", "Start on a new page"), !!props.pageBreakBefore, (pageBreakBefore) => set({ pageBreakBefore })))),
    ];
  }

  private table() {
    const { editor } = this;
    const table = editor.table!;
    const { raw } = editor.doc;
    const path = J(table.path);
    const numbers = editor.block ? editor.doc.cellsIn(editor.block).map(({ cellIdx }) => cellIdx) : table.cell >= 0 ? [table.cell] : [...new Set(editor.doc.cells(table).map(({ cellIdx }) => cellIdx))];
    const cell = JSON.parse(raw.getCellPropertiesByPath(table.sec, table.para, path, numbers[0])) as { width: number; height: number; paddingLeft: number; paddingRight: number; paddingTop: number; paddingBottom: number; verticalAlign: number; textDirection: number; isHeader: boolean; cellProtect: boolean; fillType: string; fillColor: string; fieldName: string };
    const props = JSON.parse(raw.getTablePropertiesByPath(table.sec, table.para, path)) as { treatAsChar?: boolean; repeatHeader: boolean; pageBreak: number; cellSpacing: number };
    const keep = (run: () => void) => { const { block, object } = editor; editor.change(L("표", "Table"), run); if (block) editor.selectBlock(block); else if (object) editor.selectObject(object); };
    const setCells = (change: Record<string, unknown>) => keep(() => numbers.forEach((number) => raw.setCellPropertiesByPath(table.sec, table.para, path, number, J(change))));
    const setTable = (change: Record<string, unknown>) => keep(() => done(raw.setTablePropertiesByPath(table.sec, table.para, path, J(change))));
    const borders = (to: "all" | "outer" | "inner" | "none") => keep(() => {
      const cells = editor.doc.cells(table).filter(({ cellIdx }) => numbers.includes(cellIdx));
      const r0 = Math.min(...cells.map(({ row }) => row)), c0 = Math.min(...cells.map(({ col }) => col));
      const r1 = Math.max(...cells.map((one) => one.row + one.rowSpan)), c1 = Math.max(...cells.map((one) => one.col + one.colSpan));
      const none = { type: 0, width: 0, color: "#000000" };
      const seen = new Set<number>();
      for (const one of cells) {
        if (seen.has(one.cellIdx)) continue;
        seen.add(one.cellIdx);
        const change: Record<string, Line> = {};
        for (const [side, edge] of [["borderTop", one.row === r0], ["borderBottom", one.row + one.rowSpan === r1], ["borderLeft", one.col === c0], ["borderRight", one.col + one.colSpan === c1]] as const) {
          if (to === "all" || (to === "outer" && edge) || (to === "inner" && !edge)) change[side] = this.line;
          else if (to === "none") change[side] = none;
        }
        if (Object.keys(change).length) raw.setCellPropertiesByPath(table.sec, table.para, path, one.cellIdx, J(change));
      }
    });
    const count = numbers.length > 1 ? L(`셀 ${numbers.length}개`, `${numbers.length} cells`) : L("셀", "Cell");
    return [
      group(count,
        field(L("배경", "Fill"), colorButton(cell.fillType === "solid" ? cell.fillColor : undefined, L("셀 배경색", "Cell fill"), L("없음", "None"), (color) => setCells(color ? { fillType: "solid", fillColor: color, patternType: -1 } : { fillType: "none" }))),
        field(L("세로 정렬", "Vertical"), segments(cell.verticalAlign, [[0, L("위", "Top"), L("위쪽", "Top")], [1, L("가운데", "Middle"), L("가운데", "Middle")], [2, L("아래", "Bottom"), L("아래쪽", "Bottom")]], (verticalAlign) => setCells({ verticalAlign }))),
        field(L("글자 방향", "Direction"), segments(cell.textDirection, [[0, L("가로", "Across"), L("가로쓰기", "Horizontal")], [1, L("세로", "Down"), L("세로쓰기", "Vertical")]], (textDirection) => setCells({ textDirection }))),
        numbers.length === 1 && table.cell >= 0 && field(L("필드 이름", "Field name"), h("input", { type: "text", value: cell.fieldName ?? "", onchange: (event: Event) => setCells({ fieldName: (event.target as HTMLInputElement).value }) })),
        h("div", { class: "checks" }, check(L("제목 셀", "Header cell"), cell.isHeader, (isHeader) => setCells({ isHeader })), check(L("셀 보호", "Protected"), cell.cellProtect, (cellProtect) => setCells({ cellProtect })))),
      group(L("테두리", "Borders"),
        pair(choice(nearest(this.line.type, LINES), LINES, (type) => (this.line = { ...this.line, type }), L("선 종류", "Line style")), choice(nearest(this.line.width, WIDTHS), WIDTHS, (width) => (this.line = { ...this.line, width }), L("선 굵기", "Line width")), colorButton(this.line.color, L("선 색", "Line color"), null, (color) => { this.line = { ...this.line, color: color! }; this.render(); })),
        h("div", { class: "segments" }, ...([["all", L("모두", "All")], ["outer", L("바깥쪽", "Outside")], ["inner", L("안쪽", "Inside")], ["none", L("없음", "None")]] as const).map(([to, label]) => h("button", { type: "button", onclick: () => borders(to) }, label)))),
      group(L("안 여백", "Cell margins"), pair(...([[L("왼쪽", "Left"), "paddingLeft"], [L("오른쪽", "Right"), "paddingRight"]] as const).map(([label, key]) => field(label, numberInput(huToMm(cell[key]), { min: 0, max: 100, step: 0.5, unit: "mm", onchange: (value) => setCells({ applyInnerMargin: true, [key]: mmToHu(value) }) })))),
        pair(...([[L("위", "Top"), "paddingTop"], [L("아래", "Bottom"), "paddingBottom"]] as const).map(([label, key]) => field(label, numberInput(huToMm(cell[key]), { min: 0, max: 100, step: 0.5, unit: "mm", onchange: (value) => setCells({ applyInnerMargin: true, [key]: mmToHu(value) }) }))))),
      group(L("표 전체", "Whole table"),
        field(L("쪽 경계에서", "At page ends"), choice(props.pageBreak, [[0, L("나누지 않음", "Keep whole")], [1, L("셀 단위로 나눔", "Split by row")], [2, L("나눔", "Split")]], (pageBreak) => setTable({ pageBreak }))),
        h("div", { class: "checks" }, check(L("제목 줄 반복", "Repeat header row"), props.repeatHeader, (repeatHeader) => setTable({ repeatHeader })), props.treatAsChar !== undefined && check(L("글자처럼 취급", "In line with text"), props.treatAsChar, (treatAsChar) => setTable({ treatAsChar })))),
    ];
  }

  private object(object: ObjectRef) {
    const { editor } = this;
    const props = editor.doc.objectProps(object);
    const set = (change: Record<string, unknown>) => { editor.change(L("개체", "Object"), () => editor.doc.setObjectProps(object, change)); editor.selectObject(object); };
    const mm = (key: string, min = 0) => numberInput(huToMm(Number(props[key] ?? 0)), { min, max: 2000, step: 1, unit: "mm", onchange: (value) => set({ [key]: mmToHu(value) }) });
    const inline = props.treatAsChar === true;
    const picture = object.type === "image";
    const equation = object.type === "equation";
    const shape = !picture && !equation;
    return [
      equation && group(L("수식", "Equation"), h("button", { type: "button", class: "button", onclick: () => this.view.onOpenObject(object) }, L("수식 고치기", "Edit equation"))),
      !equation && group(L("크기", "Size"), pair(field(L("너비", "Width"), mm("width", 1)), field(L("높이", "Height"), mm("height"))), object.type !== "line" && field(L("회전", "Rotation"), numberInput(Number(props.rotationAngle ?? 0), { min: -360, max: 360, step: 15, unit: "°", onchange: (rotationAngle) => set({ rotationAngle }) }))),
      group(L("배치", "Layout"),
        check(L("글자처럼 취급", "In line with text"), inline, (treatAsChar) => set({ treatAsChar })),
        !inline && field(L("본문과의 배치", "Text wrap"), choice(String(props.textWrap), [["Square", L("어울림", "Square")], ["TopAndBottom", L("자리 차지", "Top and bottom")], ["InFrontOfText", L("글 앞으로", "In front of text")], ["BehindText", L("글 뒤로", "Behind text")]], (textWrap) => set({ textWrap }))),
        !inline && pair(field(L("가로", "Across"), mm("horzOffset", -500)), field(L("세로", "Down"), mm("vertOffset", -500)))),
      picture && isChart(this.editor) && group(L("차트", "Chart"), h("button", { type: "button", class: "button", onclick: () => void redrawChart(this.editor) }, L("차트 다시 그리기", "Draw chart again"))),
      picture && group(L("그림", "Picture"),
        pair(field(L("밝기", "Brightness"), numberInput(Number(props.brightness ?? 0), { min: -100, max: 100, step: 5, unit: "%", onchange: (brightness) => set({ brightness }) })), field(L("대비", "Contrast"), numberInput(Number(props.contrast ?? 0), { min: -100, max: 100, step: 5, unit: "%", onchange: (contrast) => set({ contrast }) }))),
        field(L("효과", "Effect"), choice(String(props.effect), [["RealPic", L("원래 그림", "Original")], ["GrayScale", L("회색조", "Grayscale")], ["BlackWhite", L("흑백", "Black and white")]], (effect) => set({ effect }))),
        h("div", { class: "checks" }, check(L("좌우 뒤집기", "Flip across"), props.horzFlip === true, (horzFlip) => set({ horzFlip })), check(L("상하 뒤집기", "Flip down"), props.vertFlip === true, (vertFlip) => set({ vertFlip })))),
      shape && group(L("선", "Line"), pair(
        field(L("색", "Color"), colorButton(colorToHex(Number(props.borderColor ?? 0)), L("선 색", "Line color"), null, (color) => set({ borderColor: hexToColor(color!) }))),
        field(L("굵기", "Width"), numberInput(huToMm(Number(props.borderWidth ?? 0)), { min: 0, max: 20, step: 0.1, unit: "mm", onchange: (value) => set({ borderWidth: mmToHu(value) }) }))),
      field(L("종류", "Style"), choice(nearest(Number(props.lineType ?? 1), LINES.slice(0, 4)), LINES.slice(0, 4), (lineType) => set({ lineType }))),
      object.type === "line" && field(L("화살표", "Arrows"), segments(`${Number(props.arrowStart ?? 0) > 0}/${Number(props.arrowEnd ?? 0) > 0}`, [["false/false", "—", L("없음", "None")], ["false/true", "→", L("끝", "End")], ["true/true", "↔", L("양쪽", "Both")]], (to) => set({ arrowStart: to.startsWith("true") ? 1 : 0, arrowEnd: to.endsWith("true") ? 1 : 0 })))),
      shape && object.type !== "line" && group(L("채우기", "Fill"), field(L("색", "Color"), colorButton(props.fillType === "solid" ? colorToHex(Number(props.fillBgColor ?? 0)) : undefined, L("채우기 색", "Fill color"), L("없음", "None"), (color) => set(color ? { fillType: "solid", fillBgColor: hexToColor(color) } : { fillType: "none" })))),
      group(L("설명", "Description"), h("input", { type: "text", value: String(props.description ?? ""), "aria-label": L("대체 글", "Alternative text"), placeholder: L("그림을 볼 수 없는 사람을 위한 글", "For people who cannot see it"), onchange: (event: Event) => set({ description: (event.target as HTMLInputElement).value }) })),
    ];
  }

  private page() {
    const { editor } = this;
    const { raw } = editor.doc;
    const { sec } = editor.ctx;
    interface PageDef { width: number; height: number; landscape: boolean; marginLeft: number; marginRight: number; marginTop: number; marginBottom: number; marginHeader: number; marginFooter: number; marginGutter: number }
    const page = JSON.parse(raw.getPageDef(sec)) as PageDef;
    const columns = JSON.parse(raw.getColumnDef(sec)) as { columnCount: number; spacing: number };
    const number = JSON.parse(raw.getPageNumberPosition(sec)) as { exists: boolean; position?: number; format?: number; dash?: boolean };
    const border = JSON.parse(raw.getPageBorderFill(sec)) as { borderTop: Line; fillType: string; fillColor: string };
    const change = (run: () => unknown) => editor.change(L("쪽 모양", "Page setup"), run);
    const set = (props: Partial<PageDef>) => change(() => done(raw.setPageDef(sec, J({ ...page, ...props }))));
    const papers: [string, string, number, number][] = [["A4", "A4", 210, 297], ["A3", "A3", 297, 420], ["A5", "A5", 148, 210], ["B4", "B4", 257, 364], ["B5", "B5", 182, 257], ["letter", "Letter", 215.9, 279.4], ["legal", "Legal", 215.9, 355.6]];
    const paper = papers.find(([, , width, height]) => Math.abs(huToMm(page.width) - width) < 1 && Math.abs(huToMm(page.height) - height) < 1)?.[0] ?? "custom";
    const mm = (key: keyof PageDef) => numberInput(huToMm(page[key] as number), { min: 0, max: 1000, step: 1, unit: "mm", onchange: (value) => set({ [key]: mmToHu(value) }) });
    const setNumber = (position: number, format = number.format ?? 0, dash = number.dash ?? true) => change(() => done(raw.setPageNumberPosition(sec, position, format, dash)));
    return [
      editor.doc.sectionCount > 1 && h("p", { class: "hint" }, L(`${sec + 1}구역에 적용됩니다.`, `Applies to section ${sec + 1}.`)),
      group(L("용지", "Paper"), field(L("크기", "Size"), choice(paper, [...papers.map(([key, name, width, height]) => [key, `${name} (${width} × ${height})`] as [string, string]), ["custom", L("사용자 정의", "Custom")]], (key) => {
        const found = papers.find(([one]) => one === key);
        if (found) set({ width: mmToHu(found[2]), height: mmToHu(found[3]) });
      })), pair(field(L("너비", "Width"), mm("width")), field(L("높이", "Height"), mm("height"))),
      field(L("방향", "Orientation"), segments(page.landscape, [[false, L("세로", "Portrait"), L("세로", "Portrait")], [true, L("가로", "Landscape"), L("가로", "Landscape")]], (landscape) => set({ landscape })))),
      group(L("여백", "Margins"), pair(field(L("위", "Top"), mm("marginTop")), field(L("아래", "Bottom"), mm("marginBottom"))), pair(field(L("왼쪽", "Left"), mm("marginLeft")), field(L("오른쪽", "Right"), mm("marginRight"))), pair(field(L("머리말", "Header"), mm("marginHeader")), field(L("꼬리말", "Footer"), mm("marginFooter")))),
      group(L("단", "Columns"), pair(field(L("개수", "Count"), numberInput(columns.columnCount, { min: 1, max: 10, step: 1, onchange: (count) => change(() => done(raw.setColumnDef(sec, count, 0, 1, columns.spacing || mmToHu(8)))) })), field(L("간격", "Gap"), numberInput(huToMm(columns.spacing), { min: 0, max: 100, step: 1, unit: "mm", onchange: (gap) => change(() => done(raw.setColumnDef(sec, columns.columnCount, 0, 1, mmToHu(gap)))) })))),
      group(L("쪽 번호", "Page numbers"),
        field(L("위치", "Position"), choice(number.exists ? number.position ?? 0 : 0, [[0, L("없음", "None")], [1, L("위 왼쪽", "Top left")], [2, L("위 가운데", "Top center")], [3, L("위 오른쪽", "Top right")], [4, L("아래 왼쪽", "Bottom left")], [5, L("아래 가운데", "Bottom center")], [6, L("아래 오른쪽", "Bottom right")], [8, L("바깥쪽 아래", "Bottom outside")]], (position) => setNumber(position))),
        number.exists && field(L("모양", "Format"), choice(number.format ?? 0, [[0, "1, 2, 3"], [1, "①, ②, ③"], [2, "Ⅰ, Ⅱ, Ⅲ"], [3, "ⅰ, ⅱ, ⅲ"]], (format) => setNumber(number.position ?? 5, format))),
        number.exists && check(L("줄표 넣기 (- 1 -)", "With dashes (- 1 -)"), !!number.dash, (dash) => setNumber(number.position ?? 5, number.format, dash))),
      group(L("쪽 테두리와 배경", "Page border and fill"),
        check(L("테두리", "Border"), border.borderTop.type > 0, (on) => change(() => { const line = on ? { type: 1, width: 1, color: "#000000" } : { type: 0, width: 0, color: "#000000" }; done(raw.setPageBorderFill(sec, J({ borderLeft: line, borderRight: line, borderTop: line, borderBottom: line }))); })),
        field(L("배경", "Fill"), colorButton(border.fillType === "solid" ? border.fillColor : undefined, L("쪽 배경색", "Page fill"), L("없음", "None"), (color) => change(() => done(raw.setPageBorderFill(sec, J({ borderLeft: border.borderTop, borderRight: border.borderTop, borderTop: border.borderTop, borderBottom: border.borderTop, ...(color ? { fillType: "solid", fillColor: color, patternType: -1 } : { fillType: "none" }) }))))))),
    ];
  }
}
