import type { Editor } from "../editor/editor.ts";
import { done } from "../engine/doc.ts";
import { asideOf, GRID, linesOf, makePara, makeSection, makeText, readModel, type Model } from "../convert/model.ts";
import { L } from "../i18n.ts";
import { insertModel } from "../convert/build.ts";
import { chartData, describe, drawChart, misfit, type Form } from "../io/chart.ts";
import { checkOfficial, type Finding, type Rule } from "../io/official.ts";
import { compareLines, type Part, type Row } from "../io/diff.ts";
import { ACCEPT, baseName, readMarkdown, type Files } from "../io/files.ts";
import { parseRows, safeName } from "../io/merge.ts";
import { cover, findPersonal, type Kind } from "../io/privacy.ts";
import { download, h } from "../util.ts";
import { icon } from "./icons.ts";
import { check, dialog, field, segments, textInput, toast } from "./kit.ts";

// What works on the whole document: other formats, personal data, comparing.

const nameOf = (editor: Editor) => baseName(editor.name) || L("제목 없음", "Untitled");
const modelOf = (editor: Editor) => { editor.settle(); return readModel(editor.doc.raw.exportHwpx()); };

export async function exportAs(editor: Editor, format: "docx" | "md") {
  try {
    const model = modelOf(editor);
    const name = nameOf(editor);
    if (format === "docx") {
      const { toDocx } = await import("../convert/docx.ts");
      const bytes = await toDocx(model, name, async ({ script, size, color }) => {
        const svg = editor.doc.raw.renderEquationPreview(script, Math.round(size * 100), parseInt(color.slice(5, 7) + color.slice(3, 5) + color.slice(1, 3), 16));
        const picture = new Image();
        picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        await picture.decode();
        const { naturalWidth: width, naturalHeight: height } = picture;
        if (!width || !height) return null;
        const canvas = h("canvas", { width: width * 3, height: height * 3 });
        canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        return blob && { bytes: new Uint8Array(await blob.arrayBuffer()), width: width * 0.75, height: height * 0.75 };
      });
      download(bytes as BlobPart, `${name}.docx`, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    } else {
      const { packMarkdown } = await import("../convert/markdown.ts");
      const file = packMarkdown(model, name);
      download(file.bytes as BlobPart, file.name, file.type);
    }
    toast(model.lost ? L(`저장했습니다. 이 형식으로 옮기지 못한 도형이나 개체가 ${model.lost}개 있습니다.`, `Saved. ${model.lost} shape(s) or object(s) could not be converted.`) : L("다운로드 폴더에 저장했습니다", "Saved to your downloads"), { time: model.lost ? 8000 : 3000 });
  } catch (error) { editor.onError(error); }
}

/** Saves pages as pictures: one as it is, more of them together in a ZIP file. */
export async function exportImages(editor: Editor, files: Files, page: number) {
  editor.settle();
  const count = editor.doc.pageCount;
  let every = count === 1, scale = 2;
  const which = segments<boolean>(every, [[false, L("지금 쪽", "This page"), L(`${page + 1}쪽만`, `Only page ${page + 1}`)], [true, L("모든 쪽", "All pages"), L(`${count}쪽 전부, ZIP 파일`, `All ${count} pages in a ZIP file`)]], (value) => { every = value; });
  const quality = segments<number>(scale, [[1, L("보통", "Normal"), "96 dpi"], [2, L("선명", "Sharp"), "192 dpi"], [3, L("인쇄용", "Print"), "288 dpi"]], (value) => { scale = value; });
  if (!(await dialog({ title: L("그림(PNG)으로 저장", "Save as pictures (PNG)"), ok: L("저장", "Save"), body: h("div", {}, count > 1 && h("div", { class: "field" }, h("span", {}, L("범위", "Pages")), which), h("div", { class: "field" }, h("span", {}, L("해상도", "Resolution")), quality)) }))) return;
  const { doc, version } = editor, name = safeName(nameOf(editor)) || "document";
  const draw = async (index: number) => {
    const canvas = document.createElement("canvas"), { width, height } = doc.pages()[index];
    // Browsers refuse canvases that are too large.
    doc.raw.renderPageToCanvas(index, canvas, Math.min(scale, Math.sqrt(16_000_000 / (width * height))));
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error(L("그림을 만들지 못했습니다", "The picture could not be made"));
    return new Uint8Array(await blob.arrayBuffer());
  };
  try {
    // Pieces of fonts and pictures load only when a page asks for them for the first time.
    const pages = every ? Array.from({ length: count }, (_, index) => index) : [Math.min(page, count - 1)];
    const pictures: Record<string, Uint8Array> = {};
    for (const index of pages) {
      files.progress((index + 1) / count);
      await draw(index);
      await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 4000))]);
      if (editor.doc !== doc || editor.version !== version) throw new Error(L("저장하는 동안 문서가 바뀌었습니다", "The document changed meanwhile"));
      pictures[`${name}-${String(index + 1).padStart(String(count).length, "0")}.png`] = await draw(index);
    }
    const [[only, bytes]] = Object.entries(pictures);
    if (pages.length === 1) download(bytes as BlobPart, only, "image/png");
    else download((await import("fflate")).zipSync(pictures, { level: 0 }) as BlobPart, `${name}.zip`, "application/zip");
    toast(L("다운로드 폴더에 저장했습니다", "Saved to your downloads"), { time: 3000 });
  } catch (error) { editor.onError(error); } finally { files.progress(null); }
}

// Content from elsewhere

const report = (lost: number) => { if (lost) toast(L(`옮기지 못한 그림이나 개체가 ${lost}개 있습니다.`, `${lost} picture(s) or object(s) could not be converted.`), { time: 8000 }); };

export function insertDocument(editor: Editor, files: Files) {
  const input = h("input", { type: "file", accept: ACCEPT, "aria-label": L("끼워 넣을 문서", "Document to insert"), onchange: () => { if (input.files?.[0]) void insertFile(editor, files, input.files[0]); } });
  input.click();
}
export async function insertFile(editor: Editor, files: Files, file: File) {
  const { doc } = editor;
  try {
    files.progress(1, L("문서를 끼워 넣는 중", "Inserting the document"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const part = await files.readPart(file);
    if (!part || editor.doc !== doc) return part?.raw?.free();
    const { raw } = part;
    try {
      const label = L("문서 끼워 넣기", "Insert a document"), { ctx } = editor.caret;
      if (!raw || ctx.t !== "body") return report(editor.insertContent(part.model ?? readModel(raw!.exportHwpx()), label));
      editor.change(label, () => {
        const at = editor.collapsed ? editor.caret : doc.remove(editor.range);
        // The first paragraph of a section holds its settings and cannot be taken over, so an empty one takes its place.
        const sections = Array.from({ length: raw.getSectionCount() }, (_, section) => { done(raw.splitParagraph(section, 0, 0)); return raw.getParagraphCount(section); });
        const request = (section: number, insertBefore: number, dryRun: boolean) => done(doc.raw.importParagraphBlock(raw, JSON.stringify({ request: { sourceSection: section, sourceStart: 1, sourceEnd: sections[section], targetSection: ctx.sec, insertBefore, count: 1 }, dryRun })));
        let p = at.o ? doc.split(at).p : at.p;
        // Nothing can stand in front of the first paragraph of a section either.
        if (p === 0) { doc.split({ ctx, p: 0, o: 0 }); p = 1; }
        try { sections.forEach((_, section) => request(section, p, true)); } catch (error) {
          console.warn(error);
          const { end, lost } = insertModel(doc, { ctx, p, o: 0 }, readModel(raw.exportHwpx()));
          report(lost);
          return editor.select(end);
        }
        const empty = p === 1 && !doc.paraLength(ctx, 0);
        sections.forEach((_, section) => { const before = doc.paraCount(ctx); request(section, p, false); p += doc.paraCount(ctx) - before; });
        if (empty) { doc.merge(ctx, 1); p--; }
        editor.select({ ctx, p: Math.min(p, doc.paraCount(ctx) - 1), o: 0 });
      });
    } finally { raw?.free(); }
  } catch (error) { editor.onError(error); } finally { files.progress(null); }
}

/** Text with Markdown signs, such as the answer of an assistant, as formatted content. */
export async function insertMarkdown(editor: Editor) {
  const input = h("textarea", { rows: 14, required: true, spellcheck: false, placeholder: L("# 제목\n\n- 목록\n- **굵게**, [링크](https://…)\n\n| 표 | 값 |\n|---|---|\n| 가 | 1 |\n\n$\\frac{a}{b}$", "# Title\n\n- List\n- **Bold**, [link](https://…)\n\n| Table | Value |\n|---|---|\n| a | 1 |\n\n$\\frac{a}{b}$") });
  const text = await dialog({ title: L("마크다운 넣기", "Insert Markdown"), wide: true, ok: L("넣기", "Insert"), read: () => input.value, body: h("div", {}, field(L("마크다운", "Markdown"), input, L("제목, 목록, 표, 링크, 수식, 각주를 한글 문서의 서식으로 바꿔 넣습니다. ChatGPT나 Claude의 답변도 그대로 붙여 넣으면 됩니다.", "Headings, lists, tables, links, formulas and footnotes become those of the document. Answers of ChatGPT or Claude work as they are."))) });
  if (text?.trim()) await placeMarkdown(editor, text);
}
async function placeMarkdown(editor: Editor, text: string) {
  const { doc } = editor;
  try {
    const model = await readMarkdown(text);
    if (editor.doc === doc) report(editor.insertContent(model, L("마크다운 넣기", "Insert Markdown")));
  } catch (error) { editor.onError(error); }
}
/** Offers formatting for text that was pasted with its signs. */
export function offerMarkdown(editor: Editor, text: string, isLast: () => boolean) {
  toast(L("마크다운으로 쓴 글 같습니다.", "This looks like Markdown."), { time: 12_000, action: [L("서식으로 바꾸기", "Format it"), () => {
    if (!isLast()) return toast(L("그 뒤에 문서를 고쳐서 바꿀 수 없습니다. ‘넣기 > 마크다운’에 붙여 넣어 주세요.", "The document has changed since. Use Insert > Markdown instead."), { time: 7000 });
    editor.undo();
    void placeMarkdown(editor, text);
  }] });
}

/** Turns paragraphs with tabs or commas into a table. */
export async function textToTable(editor: Editor) {
  const { ctx, a, b } = editor.range;
  if (ctx.t !== "body" && ctx.t !== "cell") return;
  const { doc } = editor, whole = { ctx, a: { p: a.p, o: 0 }, b: { p: b.p, o: doc.paraLength(ctx, b.p) } };
  const text = doc.textOf(whole);
  const lines = text.split("\n").filter((line) => line.trim());
  if (!lines.length) return toast(L("표로 바꿀 글을 고르세요", "Select the text for the table"));
  type Sign = "tab" | "comma" | "space" | "none";
  const split: Record<Sign, () => string[][]> = { tab: () => lines.map((line) => line.split("\t")), comma: () => parseRows(lines.join("\n").replace(/\t/g, " ")), space: () => lines.map((line) => line.trim().split(/\s+/)), none: () => lines.map((line) => [line]) };
  let sign: Sign = text.includes("\t") ? "tab" : lines.every((line) => line.includes(",")) ? "comma" : lines.length > 1 && lines.every((line) => /\S\s+\S/.test(line)) ? "space" : "none", head = true;
  const size = h("p", { class: "hint", role: "status" });
  const read = () => { const rows = split[sign](); return { rows, cols: Math.max(...rows.map((row) => row.length)) }; };
  const show = () => { const { rows, cols } = read(); size.textContent = L(`${rows.length}줄 × ${cols}칸`, `${rows.length} × ${cols}`); };
  show();
  const pick = segments<Sign>(sign, [["tab", L("탭", "Tab"), L("탭에서 나누기", "Split at tabs")], ["comma", L("쉼표", "Comma"), L("쉼표에서 나누기", "Split at commas")], ["space", L("빈칸", "Space"), L("빈칸에서 나누기", "Split at spaces")], ["none", L("한 칸으로", "One column"), L("나누지 않기", "Do not split")]], (value) => { sign = value; show(); });
  if (!(await dialog({ title: L("글을 표로 바꾸기", "Turn text into a table"), ok: L("바꾸기", "Convert"), body: h("div", {}, h("div", { class: "field" }, h("span", {}, L("나누는 곳", "Split at")), pick), check(L("첫 줄을 제목 줄로", "The first row is a header"), head, (on) => { head = on; }), size) }))) return;
  const { rows, cols } = read();
  const cells = rows.flatMap((row, r) => Array.from({ length: cols }, (_, c) => ({ row: r, col: c, rows: 1, cols: 1, width: 0, height: 0, valign: "CENTER", header: head && !r, box: head && !r ? { ...GRID, fill: "#e9edf8" } : GRID, blocks: [makePara(row[c]?.trim() ? [makeText(row[c].trim())] : [], { align: head && !r ? "CENTER" : "LEFT" })] })));
  const model: Model = { sections: [makeSection([{ kind: "table", rows: rows.length, cols, cells, align: "LEFT", framed: false }])], lists: new Map(), memos: [], lost: 0 };
  editor.select({ ctx, ...whole.b }, { ctx, ...whole.a });
  editor.insertContent(model, L("글을 표로 바꾸기", "Turn text into a table"));
}

/** Draws the numbers of a table, or of the cells that are selected, and puts the picture below the table. */
export async function tableChart(editor: Editor) {
  const { table, block, doc } = editor;
  if (!table) return;
  const cells = doc.cells(table), seen = new Set<number>();
  const inside = cells.filter(({ cellIdx, row, col }) => !seen.has(cellIdx) && !!seen.add(cellIdx) && (!block || (row >= block.r0 && row <= block.r1 && col >= block.c0 && col <= block.c1)));
  const top = Math.min(...inside.map(({ row }) => row)), left = Math.min(...inside.map(({ col }) => col));
  const rows = Array.from({ length: Math.max(...inside.map(({ row }) => row)) - top + 1 }, () => Array<string>(Math.max(...inside.map(({ col }) => col)) - left + 1).fill(""));
  for (const { cellIdx, row, col } of inside) {
    const ctx = doc.cellCtx(table, cellIdx), last = doc.paraCount(ctx) - 1;
    rows[row - top][col - left] = doc.textOf({ ctx, a: { p: 0, o: 0 }, b: { p: last, o: doc.paraLength(ctx, last) } });
  }
  let turned = false, totals = false, form: Form = "column";
  if (!chartData(rows) && !chartData(rows, true)) return toast(L("표에 숫자가 없어서 차트를 만들 수 없습니다", "This table has no numbers to draw"));
  if (!chartData(rows)) turned = true;
  const width = 420, height = 240, canvas = h("canvas", { width: width * 3, height: height * 3, class: "chart-preview", role: "img" });
  const context = canvas.getContext("2d")!, note = h("p", { class: "hint", role: "status" });
  const read = () => chartData(rows, turned, totals);
  const draw = () => {
    const data = read(), wrong = data ? misfit(data, form) : null;
    context.setTransform(3, 0, 0, 3, 0, 0);
    context.clearRect(0, 0, width, height);
    canvas.hidden = !data || !!wrong;
    if (data && !wrong) { drawChart(context, data, form, title.value.trim(), width, height, getComputedStyle(document.body).fontFamily); canvas.setAttribute("aria-label", describe(data, title.value.trim())); }
    note.textContent = !data ? L("이 방향으로는 숫자를 찾지 못했습니다.", "No numbers were found in this direction.") : wrong === "many" ? L("계열이 8개보다 많습니다. 필요한 칸만 골라서 다시 해 보세요.", "There are more than 8 series. Select only the cells you need.")
      : wrong === "parts" ? L("원 차트는 한 계열을 8조각까지 그립니다. 필요한 칸만 골라서 다시 해 보세요.", "A pie shows one series with up to 8 parts. Select only the cells you need.") : wrong === "negative" ? L("원 차트에는 0보다 큰 수만 쓸 수 있습니다.", "A pie needs numbers above zero.") : L("그림으로 들어갑니다. 표를 고치면 차트를 다시 만드세요.", "It is added as a picture. After changing the table, make the chart again.");
  };
  const title = textInput("", { placeholder: L("제목 (없어도 됩니다)", "Title (optional)"), oninput: draw });
  const forms = segments<Form>(form, [["column", L("세로 막대", "Columns"), L("세로 막대 차트", "Column chart")], ["bar", L("가로 막대", "Bars"), L("가로 막대 차트", "Bar chart")], ["line", L("꺾은선", "Line"), L("꺾은선 차트", "Line chart")], ["pie", L("원", "Pie"), L("원 차트", "Pie chart")]], (value) => { form = value; draw(); });
  draw();
  const ok = await dialog({ title: L("표로 차트 만들기", "Make a chart from the table"), wide: true, ok: L("넣기", "Insert"), read: () => { const data = read(); return data && !misfit(data, form) ? true : undefined; }, body: h("div", {}, h("div", { class: "field" }, h("span", {}, L("모양", "Type")), forms), field(L("제목", "Title"), title), check(L("줄과 칸을 바꿔서 그리기", "Swap rows and columns"), turned, (on) => { turned = on; draw(); }), check(L("합계도 그리기", "Include totals"), totals, (on) => { totals = on; draw(); }), canvas, note) });
  const data = read();
  if (!ok || !data) return;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob || editor.doc !== doc) return;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  editor.change(L("차트", "Chart"), () => {
    const ctx = { t: "body", sec: table.sec } as const;
    if (table.para + 1 >= doc.paraCount(ctx)) doc.split({ ctx, p: table.para, o: doc.paraLength(ctx, table.para) });
    const p = table.para + 1;
    doc.split({ ctx, p, o: 0 });
    insertModel(doc, { ctx, p, o: 0 }, { sections: [makeSection([makePara([{ kind: "image", name: "chart.png", bytes, width, height, alt: describe(data, title.value.trim()) }])])], lists: new Map(), memos: [], lost: 0 });
    doc.formatPara(ctx, p, { alignment: "center", headType: "None", numberingId: 0 });
    editor.select({ ctx, p, o: doc.paraLength(ctx, p) });
  });
}

// Official documents

const RULES: Record<Rule, string> = { item: L("항목 기호", "Item signs"), date: L("날짜", "Dates"), time: L("시각", "Times"), end: L("끝 표시", "End mark") };
export async function officialCheck(editor: Editor) {
  editor.settle();
  const { doc } = editor, jobs: (Finding & { sec: number })[] = [];
  for (let sec = 0; sec < doc.sectionCount; sec++) {
    const lines = Array.from({ length: doc.raw.getParagraphCount(sec) }, (_, p) => doc.raw.getTextRange(sec, p, 0, doc.raw.getParagraphLength(sec, p)));
    // Only the end of the last section is the end of the document.
    jobs.push(...checkOfficial(lines).filter(({ rule }) => rule !== "end" || sec === doc.sectionCount - 1).map((one) => ({ ...one, sec })));
  }
  const limits = L("본문의 글만 봅니다. 표 안의 글과 자동 번호, 띄어쓰기는 확인하지 않습니다. 기준은 「행정업무의 운영 및 혁신에 관한 규정」과 그 시행규칙입니다.", "Only the main text is checked, not tables, automatic numbers or spacing. The rules are those of the Korean regulation on administrative work.");
  if (!jobs.length) return void dialog({ title: L("공문서 점검", "Check official document"), cancel: null, body: h("div", {}, h("p", {}, L("고칠 곳을 찾지 못했습니다.", "Nothing to correct was found.")), h("p", { class: "hint" }, limits)) });
  const chosen = new Set(jobs.filter(({ fix }) => fix !== undefined));
  const go = (event: Event, job: (typeof jobs)[number]) => {
    (event.currentTarget as HTMLElement).closest("dialog")!.close();
    const ctx = { t: "body", sec: job.sec } as const;
    editor.select({ ctx, p: job.p, o: doc.fromText(ctx, job.p, job.to) }, { ctx, p: job.p, o: doc.fromText(ctx, job.p, job.from) });
  };
  const shown = (text: string) => text.replace(/^ +$/, (gap) => L(`빈칸 ${gap.length}개`, `${gap.length} space(s)`)).trim().slice(0, 40);
  const row = (job: (typeof jobs)[number]) => {
    const text = job.rule === "end" && job.fix !== undefined && !job.old.trim() ? L("글 끝에 ‘  끝.’ 넣기", "Add “  끝.” at the end")
      : job.fix === undefined ? L("‘끝.’ 표시가 없습니다. 본문이 끝나는 곳에 두 칸을 띄우고 ‘끝.’을 쓰세요.", "The end mark is missing. Write “끝.” after two spaces where the text ends.") : job.rule === "end" ? L("‘끝.’ 앞을 두 칸 띄우고 마침표 찍기", "Two spaces before “끝.” and a period after it") : `${shown(job.old)} → ${job.fix}`;
    return h("div", { class: "official-row" }, job.fix === undefined ? h("span", {}, text) : check(text, true, (on) => { if (on) chosen.add(job); else chosen.delete(job); }),
      h("button", { type: "button", class: "round", "aria-label": L("문서에서 보기", "Show in the document"), title: L("문서에서 보기", "Show in the document"), onclick: (event: Event) => go(event, job) }, icon("search", 14)));
  };
  const list = h("div", { class: "privacy-list" }, ...(Object.keys(RULES) as Rule[]).filter((rule) => jobs.some((job) => job.rule === rule)).map((rule) => h("fieldset", {}, h("legend", {}, RULES[rule]), ...jobs.filter((job) => job.rule === rule).map(row))));
  const fixable = chosen.size > 0;
  const ok = await dialog({ title: L("공문서 점검", "Check official document"), wide: true, ok: fixable ? L("고치기", "Correct") : L("닫기", "Close"), cancel: fixable ? undefined : null, body: h("div", {}, h("p", {}, fixable ? L("고른 것을 고칩니다. 인용한 글이나 고유한 이름은 빼 주세요.", "The chosen ones are corrected. Leave out quotations and names.") : L("직접 고쳐야 할 곳입니다.", "These need your own correction.")), list, h("p", { class: "hint" }, limits)) });
  if (!ok || !chosen.size || editor.doc !== doc) return;
  editor.change(L("공문서 고치기", "Correct official document"), () => {
    // From the end on, so that the places of the earlier ones stay the same.
    for (const { sec, p, from, to, fix } of [...chosen].sort((a, b) => b.sec - a.sec || b.p - a.p || b.from - a.from)) {
      const ctx = { t: "body", sec } as const, a = doc.fromText(ctx, p, from), b = to > from ? doc.fromText(ctx, p, to - 1) + 1 : doc.paraLength(ctx, p);
      // New text takes the look of what stands before it, which is the old text.
      doc.insert({ ctx, p, o: b }, fix!);
      if (to > from) doc.remove({ ctx, a: { p, o: a }, b: { p, o: b } });
    }
  });
  toast(L(`${chosen.size}곳을 고쳤습니다`, `${chosen.size} place(s) corrected`), { action: [L("되돌리기", "Undo"), () => editor.undo()], time: 6000 });
}

// Personal data

const KINDS: Record<Kind, string> = {
  resident: L("주민등록번호, 외국인등록번호", "Resident registration number"), phone: L("전화번호", "Phone number"), email: L("이메일", "E-mail"), card: L("카드번호", "Card number"),
  account: L("계좌번호", "Bank account"), passport: L("여권번호", "Passport number"), license: L("운전면허번호", "Driver's licence number"), business: L("사업자등록번호", "Business number"),
};
export async function hidePersonal(editor: Editor) {
  const read = () => { const model = modelOf(editor); return [...linesOf(model), ...asideOf(model)].join("\n"); };
  let found: ReturnType<typeof findPersonal>;
  try { found = findPersonal(read()); } catch (error) { return editor.onError(error); }
  const limits = L("그림 속 글자와 이름, 주소는 찾지 못합니다. 가린 뒤에도 문서를 한 번 훑어보세요.", "Names, addresses and text in pictures are not found. Look through the document afterwards as well.");
  if (!found.length) return void dialog({ title: L("개인정보 가리기", "Hide personal data"), cancel: null, body: h("div", {}, h("p", {}, L("번호나 이메일 형태의 개인정보를 찾지 못했습니다.", "No numbers or e-mail addresses that look like personal data were found.")), h("p", { class: "hint" }, limits)) });
  let whole = false;
  const chosen = new Set(found.filter(({ kind }) => kind !== "business"));
  const list = h("div", { class: "privacy-list" });
  const draw = () => list.replaceChildren(...(Object.keys(KINDS) as Kind[]).filter((kind) => found.some((one) => one.kind === kind)).map((kind) => h("fieldset", {}, h("legend", {}, KINDS[kind]), ...found.filter((one) => one.kind === kind).map((one) =>
    check(`${one.text} → ${cover(one, whole)}${one.count > 1 ? L(` (${one.count}곳)`, ` (${one.count} places)`) : ""}`, chosen.has(one), (on) => { if (on) chosen.add(one); else chosen.delete(one); })))));
  draw();
  const pick = segments<boolean>(whole, [[false, L("일부만", "Partly"), L("일부만 가리기", "Hide a part")], [true, L("전부", "Fully"), L("전부 가리기", "Hide all of it")]], (value) => { whole = value; draw(); });
  const ok = await dialog({ title: L("개인정보 가리기", "Hide personal data"), wide: true, ok: L("가리기", "Hide"), body: h("div", {}, h("p", {}, L("고른 것을 *로 바꿉니다. 문서를 닫기 전까지 되돌릴 수 있습니다.", "The chosen ones are replaced with *. This can be undone until you close the document.")), pick, list, h("p", { class: "hint" }, limits)) });
  if (!ok || !chosen.size) return;
  // Longer ones first: a short one may be part of them.
  const jobs = [...chosen].sort((a, b) => b.text.length - a.text.length).map((one) => [one.text, cover(one, whole)] as const);
  editor.change(L("개인정보 가리기", "Hide personal data"), () => {
    const { raw } = editor.doc;
    for (const [text, stars] of jobs) {
      done(raw.replaceAll(text, stars, true));
      done(raw.replaceAllInNotesHeaders(text, stars, true));
    }
    for (const memo of editor.doc.memos()) {
      const text = jobs.reduce((all, [one, stars]) => all.replaceAll(one, stars), memo.text);
      if (text !== memo.text) done(raw.setMemoText(memo.id, text));
    }
    const summary = raw.getDocumentSummary();
    const clean = jobs.reduce((all, [one, stars]) => all.replaceAll(one, stars), summary);
    if (clean !== summary) done(raw.setDocumentSummary(clean));
  });
  // The file itself tells whether anything stayed behind, such as the address of a link. Saving renews the preview.
  const { strFromU8, unzipSync } = await import("fflate");
  const xml = Object.entries(unzipSync(editor.doc.raw.exportHwpx())).filter(([name]) => /\.(xml|hpf)$/.test(name)).map(([, bytes]) => strFromU8(bytes)).join("\n");
  const left = jobs.filter(([text]) => xml.includes(text)).map(([text]) => text);
  if (left.length) {
    void dialog({ title: L("남은 개인정보가 있습니다", "Some personal data is left"), cancel: null, body: h("div", {}, h("p", {}, L("글에서는 가렸지만 링크 주소나 필드 이름 같은 곳에 남아 있습니다. 링크를 지우거나 고친 뒤 저장하세요.", "It is hidden in the text, but stays in places such as link addresses or field names. Remove or change those before saving.")), h("ul", {}, ...left.map((text) => h("li", {}, text)))) });
  } else toast(L(`${jobs.length}가지를 가렸습니다. 저장해야 파일에 반영됩니다.`, `${jobs.length} item(s) hidden. Save to keep it in the file.`), { action: [L("되돌리기", "Undo"), () => editor.undo()], time: 8000 });
}

// Comparing

export function compare(editor: Editor, files: Files, go: (text: string) => void) {
  const input = h("input", { type: "file", accept: ACCEPT, "aria-label": L("비교할 문서", "Document to compare"), onchange: () => { if (input.files?.[0]) void compareWith(editor, files, input.files[0], go); } });
  input.click();
}
export async function compareWith(editor: Editor, files: Files, file: File, go: (text: string) => void) {
  let other: string[], own: string[];
  const tidy = (lines: string[]) => lines.map((line) => line.replace(/[\s\u00a0]+/g, " ").trim()).filter((line) => line && !/^[│ ]+$/.test(line));
  try {
    files.progress(1, L("두 문서를 비교하는 중", "Comparing the documents"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const model = await files.readOther(file);
    if (!model) return;
    other = tidy(linesOf(model, true));
    own = tidy(linesOf(modelOf(editor), true));
  } catch (error) { return editor.onError(error); } finally { files.progress(null); }

  let swapped = false;
  const names = [file.name, editor.name || L("지금 문서", "This document")];
  const side = (parts: Part[], mark: "del" | "ins") => parts.map(([type, text]) => (type === "same" ? text : h(mark, {}, text)));
  const line = (row: Row) => {
    const text = (swapped ? row.old : row.new).map(([, one]) => one).join("");
    const jump = text && row.type !== "same" && h("button", { type: "button", class: "round", "aria-label": L("문서에서 보기", "Show in the document"), title: L("문서에서 보기", "Show in the document"), onclick: (event: Event) => { (event.currentTarget as HTMLElement).closest("dialog")!.close(); go(text.split(" │ ").sort((a, b) => b.length - a.length)[0]); } }, icon("search", 14));
    return h("div", { class: `diff-row ${row.type}`, role: "row" }, h("div", { role: "cell" }, ...side(row.old, "del")), h("div", { role: "cell" }, ...side(row.new, "ins")), h("div", { role: "cell", class: "diff-go" }, jump));
  };
  const body = h("div", { class: "compare" });
  const draw = () => {
    const rows = swapped ? compareLines(own, other) : compareLines(other, own);
    const number = (type: Row["type"]) => rows.filter((row) => row.type === type).length;
    const shown: HTMLElement[] = [];
    for (let at = 0; at < rows.length;) {
      let end = at;
      while (end < rows.length && rows[end].type === "same") end++;
      if (end - at > 5) {
        const first = at ? 2 : 0, last = end < rows.length ? 2 : 0;
        shown.push(...rows.slice(at, at + first).map(line));
        const hidden = rows.slice(at + first, end - last);
        const more = h("button", { type: "button", class: "diff-more", onclick: () => more.replaceWith(...hidden.map(line)) }, L(`같은 문단 ${hidden.length}개 펼치기`, `Show ${hidden.length} equal paragraphs`));
        shown.push(more, ...rows.slice(end - last, end).map(line));
      } else shown.push(...rows.slice(at, end).map(line));
      at = end;
      while (at < rows.length && rows[at].type !== "same") shown.push(line(rows[at++]));
    }
    const [left, right] = swapped ? [names[1], names[0]] : names;
    const total = number("changed") + number("new") + number("gone");
    body.replaceChildren(
      h("p", { role: "status" }, total ? L(`바뀐 문단 ${number("changed")}개, 새 문단 ${number("new")}개, 없어진 문단 ${number("gone")}개`, `${number("changed")} changed, ${number("new")} added, ${number("gone")} removed`) : L("글이 똑같습니다", "The text is the same")),
      h("div", { class: "diff", role: "table", "aria-label": L("비교 결과", "Differences") }, h("div", { class: "diff-row head", role: "row" }, h("div", { role: "columnheader" }, L("이전: ", "Before: "), left), h("div", { role: "columnheader" }, L("이후: ", "After: "), right), h("div", { role: "cell", class: "diff-go" })), ...shown),
      h("p", { class: "hint" }, L("본문과 표의 글을 비교합니다. 서식, 그림, 각주, 머리말은 비교하지 않습니다.", "The text of the body and tables is compared, not formatting, pictures, notes or headers.")));
  };
  draw();
  const swap = h("button", { type: "button", class: "button", onclick: () => { swapped = !swapped; draw(); } }, L("이전과 이후 바꾸기", "Swap sides"));
  void dialog({ title: L("문서 비교", "Compare documents"), wide: true, full: true, cancel: null, ok: L("닫기", "Close"), extra: swap, body });
}
