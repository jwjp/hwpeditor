import { zipSync, type Zippable } from "fflate";
import type { Band, Block, Box, Char, Edge, Inline, Model, Para, Section, Table } from "./model.ts";
import { encode } from "./xml.ts";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const twips = (points: number) => Math.round(points * 20);
const emu = (points: number) => Math.max(1, Math.round(points * 12700));
const FORMATS: Record<string, string> = { DIGIT: "decimal", CIRCLED_DIGIT: "decimalEnclosedCircle", ROMAN_CAPITAL: "upperRoman", ROMAN_SMALL: "lowerRoman", LATIN_CAPITAL: "upperLetter", LATIN_SMALL: "lowerLetter", HANGUL_SYLLABLE: "ganada", HANGUL_JAMO: "chosung" };
const ALIGNS: Record<string, string> = { LEFT: "left", CENTER: "center", RIGHT: "right", DISTRIBUTE: "distribute", DISTRIBUTE_SPACE: "distribute" };
const LINES: Record<string, string> = { DASH: "dashed", DOT: "dotted", DASH_DOT: "dotDash", DASH_DOT_DOT: "dotDotDash", DOUBLE_SLIM: "double", LONG_DASH: "dashed" };

export interface Picture { bytes: Uint8Array; width: number; height: number }
/** Draws an equation, which Word has no simple counterpart for. */
export type DrawEquation = (equation: { script: string; size: number; color: string }) => Promise<Picture | null>;

export async function toDocx(model: Model, title: string, draw?: DrawEquation): Promise<Uint8Array> {
  const media: Zippable = {};
  const kinds = new Set<string>();
  const notes = { foot: [] as string[], end: [] as string[] };
  const parts: Record<string, string> = {};
  const overrides: [string, string][] = [];
  let ids = 0;

  /** Each part of the file lists what it refers to by itself. */
  class Part {
    links: string[] = [];
    relate(type: string, target: string, outside = false) {
      const id = `rId${this.links.length + 1}`;
      this.links.push(`<Relationship Id="${id}" Type="${RELATIONS}/${type}" Target="${encode(target)}"${outside ? ' TargetMode="External"' : ""}/>`);
      return id;
    }
    picture({ bytes, width, height }: Picture, extension: string, alt: string) {
      const id = ++ids;
      kinds.add(extension);
      media[`word/media/image${id}.${extension}`] = [bytes, { level: 0 }];
      const relation = this.relate("image", `media/image${id}.${extension}`);
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu(width)}" cy="${emu(height)}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${encode(alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relation}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(width)}" cy="${emu(height)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }
    save(name: string) {
      if (this.links.length) parts[`word/_rels/${name}.rels`] = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.links.join("")}</Relationships>`;
    }
  }

  // The order of the elements is fixed by the format.
  const look = (char: Char, link = false) => [
    char.font || char.latin ? `<w:rFonts w:ascii="${encode(char.latin || char.font)}" w:eastAsia="${encode(char.font || char.latin)}" w:hAnsi="${encode(char.latin || char.font)}"/>` : "",
    char.bold ? "<w:b/>" : "", char.italic ? "<w:i/>" : "", char.strike ? "<w:strike/>" : "",
    char.color !== "#000000" || link ? `<w:color w:val="${(char.color !== "#000000" ? char.color : "#0000ff").slice(1)}"/>` : "",
    Math.abs(char.spacing) >= 0.05 ? `<w:spacing w:val="${twips(char.spacing)}"/>` : "", char.ratio !== 100 ? `<w:w w:val="${Math.round(char.ratio)}"/>` : "",
    `<w:sz w:val="${Math.round(char.size * 2)}"/><w:szCs w:val="${Math.round(char.size * 2)}"/>`, char.underline || link ? '<w:u w:val="single"/>' : "",
    char.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${char.shade.slice(1)}"/>` : "", char.sup || char.sub ? `<w:vertAlign w:val="${char.sup ? "superscript" : "subscript"}"/>` : "", char.dot ? '<w:em w:val="dot"/>' : "",
  ].join("");
  const field = (code: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
  const said = (text: string) => text.split(/([\t\n])/).map((one) => (one === "\t" ? "<w:tab/>" : one === "\n" ? "<w:br/>" : one ? `<w:t xml:space="preserve">${encode(one)}</w:t>` : "")).join("");

  async function inlines(list: Inline[], part: Part): Promise<string> {
    let xml = "";
    const open = new Set<number>();
    const mark = (memos: number[] = []) => {
      for (const id of open) if (!memos.includes(id)) { open.delete(id); xml += `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`; }
      for (const id of memos) if (!open.has(id)) { open.add(id); xml += `<w:commentRangeStart w:id="${id}"/>`; }
    };
    for (const one of list) {
      if (one.kind === "text") {
        mark(one.memos);
        const safe = one.link && /^(https?|mailto|ftp):/i.test(one.link) ? one.link : "";
        const run = `<w:r><w:rPr>${look(one.char, !!safe)}</w:rPr>${said(one.text)}</w:r>`;
        xml += safe ? `<w:hyperlink r:id="${part.relate("hyperlink", safe, true)}">${run}</w:hyperlink>` : run;
      } else if (one.kind === "image") {
        const extension = (/\.(png|jpe?g|gif|bmp|tiff?|emf|wmf|svg)$/i.exec(one.name)?.[1] ?? "png").toLowerCase();
        xml += part.picture(one, extension, one.alt);
      } else if (one.kind === "equation") {
        const picture = await draw?.(one).catch(() => null);
        xml += picture ? part.picture(picture, "png", one.script) : `<w:r><w:t xml:space="preserve">${encode(one.script)}</w:t></w:r>`;
      } else if (one.kind === "page") xml += field("PAGE");
      else {
        const [store, tag, style] = one.end ? [notes.end, "endnote", "EndnoteReference"] : [notes.foot, "footnote", "FootnoteReference"];
        const number = store.push("");
        const reference = `<w:r><w:rPr><w:rStyle w:val="${style}"/></w:rPr><w:${tag}Ref/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>`;
        const inner = await blocks(one.blocks, one.end ? endPart : footPart);
        store[number - 1] = `<w:${tag} w:id="${number}">${inner.replace(/<w:p>(<w:pPr>.*?<\/w:pPr>)?/, (start) => start + reference)}</w:${tag}>`;
        xml += `<w:r><w:rPr><w:rStyle w:val="${style}"/></w:rPr><w:${tag}Reference w:id="${number}"/></w:r>`;
      }
    }
    mark();
    return xml;
  }

  const edge = (name: string, line: Edge | null, space = "") => (line ? `<w:${name} w:val="${LINES[line.style] ?? "single"}" w:sz="${Math.max(2, Math.min(96, Math.round(line.width * 8)))}" w:space="${space || 0}" w:color="${line.color.slice(1)}"/>` : "");
  const shade = (fill: string) => (fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill.slice(1)}"/>` : "");
  const edges = (tag: string, box: Box, space = "") => {
    const inner = edge("top", box.top, space) + edge("left", box.left, space) + edge("bottom", box.bottom, space) + edge("right", box.right, space);
    return inner ? `<w:${tag}>${inner}</w:${tag}>` : "";
  };
  const lists = [...model.lists.keys()];

  async function paragraph(para: Para, part: Part, section = ""): Promise<string> {
    const { head, line } = para;
    const numbered = head && lists.includes(head.list) ? `<w:numPr><w:ilvl w:val="${Math.min(8, head.level)}"/><w:numId w:val="${lists.indexOf(head.list) + 1}"/></w:numPr>` : "";
    const left = twips(para.left + Math.max(0, -para.first)) + (numbered ? 360 : 0);
    const first = twips(para.first);
    const properties = [
      para.outline ? `<w:pStyle w:val="Heading${Math.min(9, para.outline)}"/>` : "", para.keepNext ? "<w:keepNext/>" : "", para.breakBefore ? "<w:pageBreakBefore/>" : "", numbered,
      para.box ? edges("pBdr", para.box, "1") + shade(para.box.fill) : "",
      `<w:spacing w:before="${twips(para.before)}" w:after="${twips(para.after)}" ${line.exact ? `w:line="${twips(line.value)}" w:lineRule="exact"` : `w:line="${Math.round(line.value * 1.9)}" w:lineRule="auto"`}/>`,
      `<w:ind w:left="${left}" w:right="${twips(para.right)}"${numbered ? ' w:hanging="360"' : first > 0 ? ` w:firstLine="${first}"` : first < 0 ? ` w:hanging="${-first}"` : ""}/>`,
      `<w:jc w:val="${ALIGNS[para.align] ?? "both"}"/>`, `<w:rPr>${look(para.char)}</w:rPr>`, section,
    ].join("");
    return `<w:p><w:pPr>${properties}</w:pPr>${await inlines(para.inlines, part)}</w:p>`;
  }

  async function table(one: Table, part: Part): Promise<string> {
    // Cells that span columns say little about the single ones, so those come last.
    const widths = Array<number>(one.cols).fill(0);
    for (const cell of [...one.cells].sort((a, b) => a.cols - b.cols)) {
      const span = widths.slice(cell.col, cell.col + cell.cols);
      const open = span.filter((width) => !width).length;
      if (open) for (let at = cell.col; at < cell.col + cell.cols; at++) widths[at] ||= Math.max(4, (cell.width - span.reduce((sum, width) => sum + width, 0)) / open);
    }
    const rows: string[] = [];
    for (let row = 0; row < one.rows; row++) {
      let xml = "";
      let height = 0, header = false;
      for (let col = 0; col < one.cols;) {
        const cell = one.cells.find((other) => row >= other.row && row < other.row + other.rows && col >= other.col && col < other.col + other.cols);
        if (!cell) { xml += `<w:tc><w:tcPr><w:tcW w:w="${twips(widths[col])}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`; col++; continue; }
        const starts = cell.row === row;
        if (starts && cell.rows === 1) height = Math.max(height, cell.height);
        header ||= starts && cell.header;
        xml += `<w:tc><w:tcPr><w:tcW w:w="${twips(widths.slice(cell.col, cell.col + cell.cols).reduce((sum, width) => sum + width, 0))}" w:type="dxa"/>${cell.cols > 1 ? `<w:gridSpan w:val="${cell.cols}"/>` : ""}${cell.rows > 1 ? `<w:vMerge${starts ? ' w:val="restart"' : ""}/>` : ""}${edges("tcBorders", cell.box)}${shade(cell.box.fill)}<w:vAlign w:val="${{ CENTER: "center", BOTTOM: "bottom" }[cell.valign] ?? "top"}"/></w:tcPr>${starts ? await blocks(cell.blocks, part) : "<w:p/>"}</w:tc>`;
        col = cell.col + cell.cols;
      }
      rows.push(`<w:tr><w:trPr>${height ? `<w:trHeight w:val="${twips(height)}" w:hRule="atLeast"/>` : ""}${header && !one.framed ? "<w:tblHeader/>" : ""}</w:trPr>${xml}</w:tr>`);
    }
    return `<w:tbl><w:tblPr><w:tblW w:w="${twips(widths.reduce((sum, width) => sum + width, 0))}" w:type="dxa"/><w:jc w:val="${ALIGNS[one.align] ?? "left"}"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="102" w:type="dxa"/><w:right w:w="102" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${twips(width)}"/>`).join("")}</w:tblGrid>${rows.join("")}</w:tbl>`;
  }

  const GAP = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>';
  /** Tables that follow each other would become one, and a cell has to end with a paragraph. */
  async function blocks(list: Block[], part: Part, last = ""): Promise<string> {
    let xml = "";
    for (const [index, block] of list.entries()) {
      const end = index === list.length - 1;
      if (block.kind === "para") xml += await paragraph(block, part, end ? last : "");
      else xml += (await table(block, part)) + (end ? (last ? `<w:p><w:pPr>${last}</w:pPr></w:p>` : GAP) : list[index + 1].kind === "table" ? GAP : "");
    }
    return xml || `<w:p><w:pPr>${last}</w:pPr></w:p>`;
  }

  const main = new Part(), footPart = new Part(), endPart = new Part();
  let bands = 0;
  let evenOdd = false;
  async function band(kind: "header" | "footer", { apply, blocks: content }: Band, several: boolean) {
    const name = `${kind}${++bands}.xml`;
    const part = new Part();
    parts[`word/${name}`] = `${HEAD}<w:${kind === "header" ? "hdr" : "ftr"} ${W}>${await blocks(content, part)}</w:${kind === "header" ? "hdr" : "ftr"}>`;
    part.save(name);
    overrides.push([`/word/${name}`, `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml`]);
    const id = main.relate(kind, name);
    if (several) evenOdd = true;
    return `<w:${kind}Reference w:type="${apply === "EVEN" ? "even" : "default"}" r:id="${id}"/>`;
  }
  async function sectionLook(section: Section) {
    let xml = "";
    for (const kind of ["header", "footer"] as const) {
      const list = kind === "header" ? section.headers : section.footers;
      for (const apply of ["BOTH", "ODD", "EVEN"] as const) {
        const one = list.findLast((other) => other.apply === apply);
        if (one && !(apply === "ODD" && list.some((other) => other.apply === "BOTH"))) xml += await band(kind, one, apply === "EVEN");
      }
    }
    const { margin } = section;
    // Here the header stands in the top margin; in Hangul both add up.
    return `<w:sectPr>${xml}<w:type w:val="nextPage"/><w:pgSz w:w="${twips(section.width)}" w:h="${twips(section.height)}"${section.width > section.height ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${twips(margin.top + margin.header)}" w:right="${twips(margin.right)}" w:bottom="${twips(margin.bottom + margin.footer)}" w:left="${twips(margin.left)}" w:header="${twips(margin.top)}" w:footer="${twips(margin.bottom)}" w:gutter="0"/>${section.columns > 1 ? `<w:cols w:num="${section.columns}" w:space="${twips(section.gap)}"/>` : ""}</w:sectPr>`;
  }
  let body = "";
  for (const [index, section] of model.sections.entries()) {
    const own = await sectionLook(section);
    const end = index === model.sections.length - 1;
    body += (await blocks(section.blocks, main, end ? "" : own)) + (end ? own : "");
  }

  const wordType = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
  const add = (name: string, type: string, relation: string, xml: string, part?: Part) => {
    parts[`word/${name}.xml`] = HEAD + xml;
    overrides.push([`/word/${name}.xml`, `${wordType}${type}+xml`]);
    main.relate(relation, `${name}.xml`);
    part?.save(`${name}.xml`);
  };
  add("styles", "styles", "styles", `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="20"/><w:lang w:val="en-US" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${Array.from({ length: 9 }, (_, index) => `<w:style w:type="paragraph" w:styleId="Heading${index + 1}"><w:name w:val="heading ${index + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:outlineLvl w:val="${index}"/></w:pPr></w:style>`).join("")}${["Footnote", "Endnote"].map((name) => `<w:style w:type="character" w:styleId="${name}Reference"><w:name w:val="${name.toLowerCase()} reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>`).join("")}</w:styles>`);
  if (lists.length) {
    const levels = (id: string) => {
      const { bullet, levels: own } = model.lists.get(id)!;
      return Array.from({ length: bullet ? 9 : Math.min(9, own.length) }, (_, level) => `<w:lvl w:ilvl="${level}"><w:start w:val="${own[level]?.start ?? 1}"/><w:numFmt w:val="${bullet ? "bullet" : FORMATS[own[level].format] ?? "decimal"}"/><w:suff w:val="tab"/><w:lvlText w:val="${encode(bullet ?? own[level].text.replace(/\^(\d+)/g, "%$1"))}"/><w:lvlJc w:val="left"/></w:lvl>`).join("");
    };
    add("numbering", "numbering", "numbering", `<w:numbering ${W}>${lists.map((id, index) => `<w:abstractNum w:abstractNumId="${index}"><w:multiLevelType w:val="multilevel"/>${levels(id)}</w:abstractNum>`).join("")}${lists.map((_, index) => `<w:num w:numId="${index + 1}"><w:abstractNumId w:val="${index}"/></w:num>`).join("")}</w:numbering>`);
  }
  for (const [name, store, part] of [["footnote", notes.foot, footPart], ["endnote", notes.end, endPart]] as const) {
    if (store.length) add(`${name}s`, `${name}s`, `${name}s`, `<w:${name}s ${W}><w:${name} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:${name}><w:${name} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:${name}>${store.join("")}</w:${name}s>`, part);
  }
  if (model.memos.length) add("comments", "comments", "comments", `<w:comments ${W}>${model.memos.map(({ id, author, date, text }) => `<w:comment w:id="${id}" w:author="${encode(author || "-")}"${/^\d{4}-\d\d-\d\dT/.test(date) ? ` w:date="${encode(date)}"` : ""} w:initials="${encode([...(author || "-")][0])}">${text.split("\n").map((line) => `<w:p><w:r><w:t xml:space="preserve">${encode(line)}</w:t></w:r></w:p>`).join("")}</w:comment>`).join("")}</w:comments>`);
  add("settings", "settings", "settings", `<w:settings ${W}>${evenOdd ? "<w:evenAndOddHeaders/>" : ""}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`);
  parts["word/document.xml"] = `${HEAD}<w:document ${W}><w:body>${body}</w:body></w:document>`;
  main.save("document.xml");
  const types: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff", emf: "image/x-emf", wmf: "image/x-wmf", svg: "image/svg+xml" };
  const files: Record<string, string> = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...kinds].map((kind) => `<Default Extension="${kind}" ContentType="${types[kind]}"/>`).join("")}<Override PartName="/word/document.xml" ContentType="${wordType}document.main+xml"/>${overrides.map(([name, type]) => `<Override PartName="${name}" ContentType="${type}"/>`).join("")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "docProps/core.xml": `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${encode(title)}</dc:title></cp:coreProperties>`,
    ...parts,
  };
  const encoder = new TextEncoder();
  return zipSync({ ...Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, encoder.encode(xml)])), ...media });
}
