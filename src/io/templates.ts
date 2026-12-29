import type { Doc } from "../engine/doc.ts";
import type { CharProps, ParaProps } from "../engine/types.ts";
import { HwpDocument } from "../engine/engine.ts";
import { Doc as DocClass } from "../engine/doc.ts";
import { L } from "../i18n.ts";
import { length, mmToHu } from "../util.ts";

type Text = [text: string, char?: CharProps, para?: ParaProps];
interface TableBlock { rows: string[][]; widths: number[]; head?: "row" | "col" | "none"; height?: number; merge?: [number, number, number, number][] }
type Block = Text | TableBlock;
export interface Template { id: string; name: string; note: string; blocks: Block[] }

const title: CharProps = { fontName: "함초롬돋움", fontSize: 2000, bold: true };
const heading: CharProps = { fontName: "함초롬돋움", fontSize: 1300, bold: true, textColor: "#2443a8" };
const center: ParaProps = { alignment: "center" };
const gap: Text = [""];

export const templates: Template[] = [
  { id: "blank", name: L("빈 문서", "Blank"), note: L("A4, 바탕글", "A4 page"), blocks: [] },
  {
    id: "official", name: L("공문", "Official letter"), note: L("기관 시행문", "For institutions"),
    blocks: [
      [L("기 관 명", "Organization"), { ...title, fontSize: 2200 }, { ...center, spacingAfter: 2000 }],
      [L("수신  수신자 기관장", "To: Recipient")], [L("(경유)", "Via:")], [L("제목  ○○ 추진 계획 알림", "Subject: Notice of the plan"), { bold: true }, { spacingAfter: 1500, borderBottom: { type: 1, width: 5, color: "#000000" } }],
      [L("1. 귀 기관의 무궁한 발전을 기원합니다.", "1. We wish you continued success.")], [L("2. 위 호와 관련하여 아래와 같이 알려 드리니 업무에 참고하시기 바랍니다.", "2. Please find the details below.")],
      [L("가. 일시: 2027. 1. 15.(금) 14:00", "a. Date: January 15, 2027, 2 p.m."), {}, { marginLeft: 2000 }], [L("나. 장소: 본관 3층 대회의실", "b. Place: Main building, 3rd floor"), {}, { marginLeft: 2000 }], [L("다. 대상: 부서별 담당자", "c. For: Team contacts"), {}, { marginLeft: 2000 }],
      gap, [L("붙임  추진 계획 1부.  끝.", "Attachment: 1 copy of the plan. End."), {}, { spacingAfter: 4000 }],
      [L("기 관 장", "Head of the organization"), { fontSize: 1800, bold: true }, { ...center, spacingAfter: 3000 }],
      { rows: [[L("기안자", "Drafted by"), "", L("검토자", "Reviewed by"), "", L("결재권자", "Approved by"), ""]], widths: [22, 28, 22, 28, 22, 28], head: "none", height: 10 },
      [L("시행  부서명-0000 (2027. 1. 4.)    우 00000  도로명 주소    전화 02-000-0000", "No. 0000 (January 4, 2027)    Address    Phone"), { fontSize: 900 }, { spacingBefore: 800 }],
    ],
  },
  {
    id: "report", name: L("보고서", "Report"), note: L("제목, 요약 표, 본문", "Title, summary, text"),
    blocks: [
      [L("2027년 1분기 업무 추진 보고", "First quarter report 2027"), title, { ...center, spacingAfter: 600 }], [L("2027. 1. 4.(월)  기획팀", "January 4, 2027 · Planning team"), { textColor: "#717c8d" }, { ...center, spacingAfter: 2000 }],
      { rows: [[L("목적", "Purpose"), ""], [L("기간", "Period"), ""], [L("담당", "Owner"), ""]], widths: [30, 120], head: "col", height: 9 },
      [L("Ⅰ. 추진 배경", "1. Background"), heading, { spacingBefore: 2400, spacingAfter: 500 }], [L("내용을 입력하세요.", "Write here.")],
      [L("Ⅱ. 추진 현황", "2. Progress"), heading, { spacingBefore: 1600, spacingAfter: 500 }],
      { rows: [[L("구분", "Item"), L("계획", "Planned"), L("실적", "Done"), L("비고", "Note")], ["", "", "", ""], ["", "", "", ""], ["", "", "", ""]], widths: [40, 37, 37, 36], head: "row", height: 8 },
      [L("Ⅲ. 향후 계획", "3. Next steps"), heading, { spacingBefore: 1600, spacingAfter: 500 }], [L("내용을 입력하세요.", "Write here.")],
    ],
  },
  {
    id: "minutes", name: L("회의록", "Minutes"), note: L("안건, 결정, 할 일", "Agenda and actions"),
    blocks: [
      [L("회 의 록", "Meeting minutes"), title, { ...center, spacingAfter: 1800 }],
      { rows: [[L("일시", "Date"), "", L("장소", "Place"), ""], [L("작성자", "Writer"), "", L("참석자", "Attendees"), ""]], widths: [22, 53, 22, 53], head: "none", height: 9 },
      [L("안건", "Agenda"), heading, { spacingBefore: 2000, spacingAfter: 500 }], ["1. "], ["2. "],
      [L("결정 사항", "Decisions"), heading, { spacingBefore: 1600, spacingAfter: 500 }], ["1. "],
      [L("할 일", "Action items"), heading, { spacingBefore: 1600, spacingAfter: 500 }],
      { rows: [[L("할 일", "Task"), L("담당", "Owner"), L("기한", "Due")], ["", "", ""], ["", "", ""], ["", "", ""]], widths: [90, 30, 30], head: "row", height: 8 },
    ],
  },
  {
    id: "resume", name: L("이력서", "Résumé"), note: L("인적 사항, 학력, 경력", "Personal data and history"),
    blocks: [
      [L("이 력 서", "Résumé"), title, { ...center, spacingAfter: 1800 }],
      { rows: [[L("사진", "Photo"), L("성명", "Name"), "", L("생년월일", "Born"), ""], ["", L("연락처", "Phone"), "", L("이메일", "Email"), ""], ["", L("주소", "Address"), "", "", ""]], widths: [30, 22, 38, 22, 38], head: "none", height: 13, merge: [[0, 0, 2, 0], [2, 2, 2, 4]] },
      [L("학력", "Education"), heading, { spacingBefore: 2000, spacingAfter: 500 }], { rows: [[L("기간", "Period"), L("학교", "School"), L("전공", "Major"), L("구분", "Status")], ["", "", "", ""], ["", "", "", ""]], widths: [40, 45, 40, 25], head: "row", height: 8 },
      [L("경력", "Work experience"), heading, { spacingBefore: 1600, spacingAfter: 500 }], { rows: [[L("기간", "Period"), L("회사", "Company"), L("담당 업무", "Work")], ["", "", ""], ["", "", ""], ["", "", ""]], widths: [40, 40, 70], head: "row", height: 8 },
      [L("위의 내용은 사실과 다름이 없습니다.", "I confirm that the above is true."), {}, { ...center, spacingBefore: 3000 }], [L("2027년    월    일    성명            (인)", "Date                Signature"), {}, { ...center, spacingBefore: 800 }],
    ],
  },
  {
    id: "quote", name: L("견적서", "Quotation"), note: L("품목 표와 합계", "Items and total"),
    blocks: [
      [L("견 적 서", "Quotation"), title, { ...center, spacingAfter: 1800 }], [L("              귀하", "To:"), { fontSize: 1200, bold: true }], [L("아래와 같이 견적합니다.", "We are pleased to quote as follows."), {}, { spacingAfter: 800 }],
      { rows: [[L("품목", "Item"), L("규격", "Spec"), L("수량", "Qty"), L("단가", "Price"), L("금액", "Amount")], ...Array.from({ length: 6 }, () => ["", "", "", "", ""]), [L("합계", "Total"), "", "", "", ""]], widths: [50, 25, 20, 25, 30], head: "row", height: 8, merge: [[7, 0, 7, 3]] },
      [L("유효 기간: 견적일로부터 30일", "Valid for 30 days"), { fontSize: 900 }, { spacingBefore: 800 }],
    ],
  },
];

function addTable(doc: Doc, para: number, { rows, widths, head, height = 8, merge = [] }: TableBlock) {
  const { raw } = doc;
  const { controlIdx, paraIdx } = JSON.parse(raw.createTableEx(JSON.stringify({
    sectionIdx: 0, paraIdx: para, charOffset: 0, rowCount: rows.length, colCount: widths.length, treatAsChar: true, colWidths: widths.map((width) => mmToHu((width * 149) / widths.reduce((sum, one) => sum + one, 0))), rowHeights: rows.map(() => mmToHu(height)),
  }))) as { controlIdx: number; paraIdx: number };
  const table = { sec: 0, para: paraIdx, path: [{ controlIndex: controlIdx, cellIndex: 0, cellParaIndex: 0 }] };
  const path = JSON.stringify(table.path);
  rows.forEach((row, r) => row.forEach((text, c) => {
    const cell = r * widths.length + c;
    const ctx = doc.cellCtx(table, cell);
    const label = head === "row" ? r === 0 : head === "col" ? c === 0 : text !== "";
    if (text) doc.insert({ ctx, p: 0, o: 0 }, text);
    raw.setCellPropertiesByPath(0, paraIdx, path, cell, JSON.stringify({ verticalAlign: 1 }));
    if (label) {
      doc.formatChars({ ctx, a: { p: 0, o: 0 }, b: { p: 0, o: length(text) } }, { bold: true });
      raw.setCellPropertiesByPath(0, paraIdx, path, cell, JSON.stringify({ fillType: "solid", fillColor: "#e9edf8", patternColor: "#000000", patternType: -1 }));
    }
    if (label || head === "row") doc.formatPara(ctx, 0, center);
  }));
  // From the last cell on, so that the numbers of the earlier ones stay the same.
  for (const [r0, c0, r1, c1] of [...merge].reverse()) raw.mergeTableCellsByPath(0, paraIdx, path, r0, c0, r1, c1);
  return paraIdx;
}

export function buildTemplate(template: Template): HwpDocument {
  const raw = HwpDocument.createEmpty();
  raw.createBlankDocument();
  raw.setDocumentSummary(JSON.stringify({ title: "", author: "", lastSavedBy: "" }));
  const doc = new DocClass(raw);
  const body = { t: "body", sec: 0 } as const;
  template.blocks.forEach((block, index) => {
    let p = doc.paraCount(body) - 1;
    if (Array.isArray(block)) {
      const [text, char, para] = block;
      if (text) doc.insert({ ctx: body, p, o: 0 }, text);
      if (char && text) doc.formatChars({ ctx: body, a: { p, o: 0 }, b: { p, o: length(text) } }, char);
      if (para) doc.formatPara(body, p, para);
    } else p = addTable(doc, p, block);
    if (index === template.blocks.length - 1) return;
    if (doc.paraCount(body) - 1 === p) {
      doc.split({ ctx: body, p, o: doc.paraLength(body, p) });
      // A new paragraph starts with the look of the one before it.
      doc.applyStyle(body, p + 1, 0);
      doc.formatPara(body, p + 1, { alignment: "justify", marginLeft: 0, spacingBefore: 0, spacingAfter: 0, borderBottom: { type: 0, width: 0, color: "#000000" } });
      doc.formatChars({ ctx: body, a: { p: p + 1, o: 0 }, b: { p: p + 1, o: 0 } }, { fontName: "함초롬바탕", fontSize: 1000, bold: false, textColor: "#000000" });
    }
  });
  return raw;
}
