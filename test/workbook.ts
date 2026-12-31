import { strToU8, zipSync } from "fflate";

/** A small workbook with merged cells, formats, a hidden row, column and sheet, and a formula without a result. */
export function workbook(): Uint8Array {
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
  const rels = (...all: string[]) => strToU8(`<?xml version="1.0"?><Relationships xmlns="r">${all.join("")}</Relationships>`);
  return zipSync({
    "_rels/.rels": rels(rel("rId1", "officeDocument", "xl/workbook.xml")),
    "xl/_rels/workbook.xml.rels": rels(rel("rId1", "worksheet", "worksheets/sheet1.xml"), rel("rId2", "worksheet", "/xl/worksheets/sheet2.xml"), rel("rId3", "styles", "styles.xml"), rel("rId4", "sharedStrings", "sharedStrings.xml")),
    "xl/workbook.xml": strToU8('<workbook xmlns:r="r"><sheets><sheet name="매출" sheetId="1" r:id="rId1"/><sheet name="숨김" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>'),
    "xl/sharedStrings.xml": strToU8('<sst><si><t>분기별 매출</t></si><si><r><t>1분기</t></r><r><rPr><b/></rPr><t>&#10;(잠정)</t></r><rPh sb="0" eb="1"><t>발음</t></rPh></si><si><t>분기</t></si><si><t>금액</t></si><si><t>날짜</t></si></sst>'),
    "xl/styles.xml": strToU8(`<styleSheet><numFmts><numFmt numFmtId="170" formatCode="#,##0"/></numFmts><fonts><font><sz val="11"/></font><font><b/><sz val="12"/><color rgb="FFC00000"/></font></fonts>
      <fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill></fills>
      <borders><border/><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="medium"/></border></borders>
      <cellStyleXfs><xf/></cellStyleXfs><cellXfs><xf/><xf fillId="2" fontId="0" borderId="1"><alignment horizontal="center"/></xf><xf numFmtId="170" fontId="1" borderId="1"/><xf numFmtId="14"/></cellXfs></styleSheet>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><cols><col min="1" max="1" width="14"/><col min="2" max="2" width="9" hidden="1"/></cols><sheetData>
      <row r="1"><c r="A1" t="s" s="1"><v>0</v></c><c r="B1" s="1"/><c r="C1" s="1"/><c r="D1" s="1"/></row>
      <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="inlineStr"><is><t>숨긴 칸</t></is></c><c r="C2" t="s"><v>3</v></c><c r="D2" t="s"><v>4</v></c></row>
      <row r="3" hidden="1"><c r="A3"><v>999</v></c></row>
      <row r="4"><c r="A4" t="s"><v>1</v></c><c r="C4" s="2"><v>1200</v></c><c r="D4"><f>NOW()</f></c></row>
      <row r="5"><c r="A5" t="str"><f>"2"&amp;"분기"</f><v>2분기</v></c><c r="C5" s="2"><v>1500</v></c><c r="D5" s="3"><v>46387</v></c></row>
      </sheetData><mergeCells count="1"><mergeCell ref="A1:D1"/></mergeCells></worksheet>`),
    "xl/worksheets/sheet2.xml": strToU8('<worksheet><sheetData><row><c><v>1</v></c><c t="b"><v>1</v></c></row></sheetData></worksheet>'),
  });
}
