import type { Editor } from "../src/editor/editor.ts";
import type { CharProps, ObjectRef, ParaProps } from "../src/engine/types.ts";
import type { App } from "./app.ts";

/**
 * Fills the open blank document with one part of what the editor can do. Each line says how it
 * should look, so that a person can check the saved file in another program. Runs in the page.
 */
function fill(editor: Editor, part: string) {
  const J = JSON.stringify;
  const { doc } = editor;
  const { raw } = doc;
  const say = (text: string, char?: CharProps, para?: ParaProps) => {
    const { ctx, p } = editor.caret;
    const from = editor.caret.o;
    editor.type(text);
    const to = editor.caret.o;
    if (char) { editor.select({ ctx, p, o: to }, { ctx, p, o: from }); editor.formatChars(char); }
    editor.select({ ctx, p, o: to });
    if (para) editor.formatParas(para);
    return { ctx, p, from, to };
  };
  const plain = () => { editor.enter(); editor.applyStyle(0); editor.formatParas({ alignment: "justify", marginLeft: 0, marginRight: 0, indent: 0, spacingBefore: 0, spacingAfter: 0, lineSpacing: 160, headType: "None", numberingId: 0, fillType: "none", borderLeft: { type: 0, width: 0, color: "#000000" }, borderRight: { type: 0, width: 0, color: "#000000" }, borderTop: { type: 0, width: 0, color: "#000000" }, borderBottom: { type: 0, width: 0, color: "#000000" } }); editor.formatChars({ fontName: "함초롬바탕", fontSize: 1000, bold: false, italic: false, underline: false, strikethrough: false, textColor: "#000000", shadeColor: "#ffffff", superscript: false, subscript: false, ratios: Array(7).fill(100), spacings: Array(7).fill(0), emphasisDot: 0 }); };
  const line = (text: string, char?: CharProps, para?: ParaProps) => { const made = say(text, char, para); plain(); return made; };
  const title = (text: string) => line(text, { fontName: "함초롬돋움", fontSize: 1800, bold: true }, { alignment: "center", spacingAfter: 1500 });
  const table = (rows: string[][], height = 2400) => {
    const { p } = editor.caret;
    const made = JSON.parse(raw.createTableEx(J({ sectionIdx: 0, paraIdx: p, charOffset: 0, rowCount: rows.length, colCount: rows[0].length, treatAsChar: true, colWidths: rows[0].map(() => Math.floor(42000 / rows[0].length)), rowHeights: rows.map(() => height) }))) as { paraIdx: number; controlIdx: number };
    const ref = { sec: 0, para: made.paraIdx, path: [{ controlIndex: made.controlIdx, cellIndex: 0, cellParaIndex: 0 }] };
    rows.forEach((row, r) => row.forEach((text, c) => { if (text) doc.insert({ ctx: doc.cellCtx(ref, r * row.length + c), p: 0, o: 0 }, text); }));
    const body = { t: "body", sec: 0 } as const;
    editor.select({ ctx: body, p: made.paraIdx, o: doc.paraLength(body, made.paraIdx) });
    return ref;
  };
  const picture = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 240; canvas.height = 120;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#2443a8"; pen.fillRect(0, 0, 240, 120);
    pen.fillStyle = "#ffffff"; pen.beginPath(); pen.arc(120, 60, 40, 0, 7); pen.fill();
    return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) => char.charCodeAt(0));
  };
  const start = { ctx: { t: "body", sec: 0 } as const, p: 0, o: 0 };
  editor.select(start);

  const parts: Record<string, () => void> = {
    text() {
      title("글자와 문단");
      for (const [text, props] of [
        ["진하게 보여야 합니다.", { bold: true }], ["기울어져 보여야 합니다.", { italic: true }], ["밑줄이 있어야 합니다.", { underline: true }], ["가운데 취소선이 있어야 합니다.", { strikethrough: true }],
        ["빨간색 글자여야 합니다.", { textColor: "#dd4127" }], ["노란 형광펜이 칠해져 있어야 합니다.", { shadeColor: "#ffe97a" }], ["16포인트 함초롬돋움이어야 합니다.", { fontSize: 1600, fontName: "함초롬돋움" }],
        ["장평 150%여서 넓어야 합니다.", { ratios: Array(7).fill(150) }], ["자간이 넓어야 합니다.", { spacings: Array(7).fill(30) }], ["글자 위에 점이 찍혀야 합니다.", { emphasisDot: 1 }],
      ] as [string, CharProps][]) line(text, props);
      say("제곱은 x"); say("2", { superscript: true }); editor.formatChars({ superscript: false }); say(", 물은 H"); say("2", { subscript: true }); editor.formatChars({ subscript: false }); line("O처럼 작은 글자가 위와 아래에 있어야 합니다.");
      for (const [text, props] of [
        ["가운데 정렬이어야 합니다.", { alignment: "center" }], ["오른쪽 정렬이어야 합니다.", { alignment: "right" }], ["이 문단은 왼쪽 여백이 있고 첫 줄만 더 들어가 있어야 합니다. 두 줄이 넘도록 조금 길게 적어서 둘째 줄이 첫 줄보다 왼쪽에서 시작하는지 볼 수 있게 했습니다.", { marginLeft: 4000, indent: 2000 }],
        ["줄 간격이 250%여야 합니다. 두 줄이 되도록 글을 조금 길게 적습니다. 위아래 줄이 다른 문단보다 훨씬 멀리 떨어져 있어야 합니다.", { lineSpacing: 250 }],
        ["문단 위아래에 선이 있고 배경이 옅은 파란색이어야 합니다.", { fillType: "solid", fillColor: "#e9edf8", borderTop: { type: 1, width: 5, color: "#2443a8" }, borderBottom: { type: 1, width: 5, color: "#2443a8" } }],
      ] as [string, ParaProps][]) line(text, undefined, props);
      say("글머리표가 있어야 합니다."); editor.list("Bullet"); editor.enter(); say("둘째 글머리표여야 합니다."); editor.enter(); editor.list("None"); plain();
      say("1번이어야 합니다."); editor.list("Number"); editor.enter(); say("2번이어야 합니다."); editor.enter(); editor.indent(1); say("한 단계 아래 번호여야 합니다."); editor.enter(); editor.list("None"); plain();
      say("‘개요 1’ 스타일이어야 합니다."); editor.applyStyle(doc.styles().find(({ name }) => name === "개요 1")!.id); plain();
    },
    table() {
      title("표");
      line("아래 표는 첫 줄이 옅은 파란색이고, 마지막 줄의 앞 두 칸이 합쳐져 있어야 합니다. 합계는 60이어야 합니다.");
      const first = table([["품목", "규격", "수량"], ["연필", "HB", "10"], ["공책", "B5", "20"], ["지우개", "소", "30"], ["합계", "", ""]]);
      const path = J(first.path);
      for (const cell of [0, 1, 2]) raw.setCellPropertiesByPath(0, first.para, path, cell, J({ fillType: "solid", fillColor: "#e9edf8", patternColor: "#000000", patternType: -1 }));
      raw.evaluateTableFormula(0, first.para, first.path[0].controlIndex, 4, 2, "=SUM(C2:C4)", true);
      raw.mergeTableCellsByPath(0, first.para, path, 4, 0, 4, 1);
      plain();
      line("아래 표는 60줄이라 두 쪽 이상에 걸쳐 나뉘어야 합니다.");
      const long = table(Array.from({ length: 60 }, (_, index) => [`${index + 1}번째 줄`, "내용", "확인"]), 1400);
      raw.setTablePropertiesByPath(0, long.para, J(long.path), J({ treatAsChar: false, pageBreak: 1 }));
      plain();
      line("표 뒤에 이어지는 문단입니다.");
    },
    objects() {
      title("그림과 도형");
      line("아래에 파란 배경에 흰 원이 있는 그림이 있어야 합니다.");
      const { p } = editor.caret;
      const made = JSON.parse(raw.insertPictureEx(J({ sectionIdx: 0, paraIdx: p, charOffset: 0, width: 18000, height: 9000, naturalWidthPx: 240, naturalHeightPx: 120, extension: "png", description: "파란 배경의 흰 원" }), picture())) as { paraIdx?: number; controlIdx?: number };
      raw.setPictureProperties(0, made.paraIdx ?? p, made.controlIdx ?? 0, J({ treatAsChar: true }));
      editor.select({ ctx: start.ctx, p, o: doc.paraLength(start.ctx, p) });
      plain();
      line("아래에 차례로 파란 테두리의 타원, 화살표, 글이 든 글상자가 있어야 합니다.");
      const at = editor.caret.p;
      for (const [index, shapeType] of ["ellipse", "line", "textbox"].entries()) {
        const flat = shapeType === "line";
        const shape = JSON.parse(raw.createShapeControl(J({ sectionIdx: 0, paraIdx: at, charOffset: 0, width: 11000, height: flat ? 0 : 6000, horzOffset: 8504 + index * 14000, vertOffset: 40000 + (flat ? 3000 : 0), treatAsChar: false, textWrap: "InFrontOfText", shapeType }))) as { paraIdx?: number; controlIdx?: number };
        const [para, ctl] = [shape.paraIdx ?? at, shape.controlIdx ?? 0];
        raw.setShapeProperties(0, para, ctl, J({ borderColor: 0xa84324, borderWidth: 85, ...(flat ? { arrowEnd: 1 } : {}) }));
        if (shapeType === "textbox") doc.insert({ ctx: { t: "cell", sec: 0, para, path: [{ controlIndex: ctl, cellIndex: 0, cellParaIndex: 0 }] }, p: 0, o: 0 }, "글상자 안의 글");
      }
      editor.select({ ctx: start.ctx, p: at, o: doc.paraLength(start.ctx, at) });
    },
    notes() {
      title("각주, 링크, 메모, 수식");
      const note = say("이 문장 끝에 각주 번호가 있고 쪽 아래에 내용이 있어야 합니다.");
      const footnote = JSON.parse(raw.insertFootnote(0, note.p, doc.toText(start.ctx, note.p, note.to))) as { controlIdx: number };
      const inNote = { t: "note", sec: 0, para: note.p, ctl: footnote.controlIdx } as const;
      doc.insert({ ctx: inNote, p: 0, o: doc.paraLength(inNote, 0) }, "각주 내용입니다.");
      editor.select({ ctx: start.ctx, p: note.p, o: doc.paraLength(start.ctx, note.p) });
      plain();
      const link = say("여기를 누르면 jiwon.io가 열려야 합니다.");
      raw.insertHyperlinkEx(J({ target: { section: 0, para: link.p, cellPath: [] }, start: 0, end: 7, uri: "https://jiwon.io/" }));
      editor.select({ ctx: start.ctx, p: link.p, o: doc.paraLength(start.ctx, link.p) });
      plain();
      const memo = say("이 문장에는 메모가 달려 있어야 합니다.");
      raw.insertMemo(0, memo.p, 0, 5, J({ author: "한펜", text: "메모 내용입니다." }));
      editor.select({ ctx: start.ctx, p: memo.p, o: doc.paraLength(start.ctx, memo.p) });
      plain();
      line("아래에 근의 공식이 있어야 합니다.");
      raw.insertEquation(0, editor.caret.p, 0, "x = {-b +- sqrt {b^2 -4ac}} over {2a}", 1400, 0);
      editor.select({ ctx: start.ctx, p: editor.caret.p, o: doc.paraLength(start.ctx, editor.caret.p) });
      plain();
      const ruby = say("덧말: ");
      raw.insertRuby(0, ruby.p, doc.toText(start.ctx, ruby.p, ruby.to), J({ mainText: "漢字", rubyText: "한자", below: false, styleId: null }));
      for (const [header, text] of [[true, "머리말입니다"], [false, "꼬리말입니다"]] as const) {
        raw.createHeaderFooter(0, header, 0);
        doc.insert({ ctx: { t: "hf", sec: 0, header, apply: 0 }, p: 0, o: 0 }, text);
      }
      raw.setPageNumberPosition(0, 5, 0, true);
    },
    form() {
      title("양식");
      line("아래 칸을 누르면 안내문이 사라지고 바로 쓸 수 있어야 합니다.");
      for (const [label, guide, value] of [["이름: ", "이름을 입력하세요", ""], ["날짜: ", "날짜를 입력하세요", "2027. 1. 4."]]) {
        const made = say(label);
        raw.insertClickHereField(0, made.p, doc.toText(start.ctx, made.p, made.to), guide, "", label.slice(0, 2), true);
        if (value) raw.setFieldValueByName(label.slice(0, 2), value);
        editor.select({ ctx: start.ctx, p: made.p, o: doc.paraLength(start.ctx, made.p) });
        plain();
      }
    },
    long() {
      title("긴 글");
      line("모두 세 쪽 안팎이며, 문단 번호가 끊기거나 쪽 중간이 비지 않아야 합니다.");
      for (let index = 1; index <= 60; index++) line(`${index}번 문단입니다. 이 문단은 두 줄이 되도록 일부러 조금 길게 적었습니다. 쪽이 바뀌는 곳에서 줄이 겹치거나 사라지지 않는지 확인해 주세요.`);
      line("마지막 문단입니다.");
    },
    pages() {
      title("구역과 단");
      line("첫 구역은 세로 용지여야 합니다.");
      const broken = JSON.parse(raw.splitSection(0, editor.caret.p, 0)) as { section?: number };
      const sec = broken.section ?? 1;
      const page = JSON.parse(raw.getPageDef(sec)) as Record<string, unknown>;
      raw.setPageDef(sec, J({ ...page, landscape: true }));
      const body = { t: "body", sec } as const;
      doc.insert({ ctx: body, p: 0, o: 0 }, `이 구역은 가로 용지이고 두 단이어야 합니다. ${"단이 넘어가도록 글을 채웁니다. ".repeat(90)}`);
      raw.setColumnDef(sec, 2, 0, 1, 2268);
    },
  };
  parts[part]();
  const object: ObjectRef | null = null;
  editor.selectObject(object);
  editor.select(start);
  editor.version++;
  editor.emit("content");
}

export const PARTS = { text: "글자와 문단", table: "표", objects: "그림과 도형", notes: "각주, 링크, 메모, 수식", form: "양식", long: "긴 글", pages: "구역과 단" };
export type Part = keyof typeof PARTS;
export const fillWith = (app: App, part: Part) => app.page.evaluate(`(${fill.toString()})(window.hanpen.editor, ${JSON.stringify(part)})`);
