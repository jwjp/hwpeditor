import { isDesktop } from "../io/desktop.ts";
import { supplyFonts } from "../editor/fonts.ts";
import { L, lang } from "../i18n.ts";
import type { Files } from "../io/files.ts";
import { dropDraft, forget, leftDrafts, recents, type Recent } from "../io/store.ts";
import { templates, type Template } from "../io/templates.ts";
import { h } from "../util.ts";
import { icon } from "./icons.ts";
import { toast } from "./kit.ts";

export const seal = (size = 28) => {
  const mark = h("span", { class: "seal", "aria-hidden": "true", style: { width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.62}px` } });
  mark.innerHTML = '<svg viewBox="0 0 32 32"><rect width="32" height="32" rx="7"/><path d="M8.500 7.500h7M6.500 11.500h11M12 14.300a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7ZM22 6.500v15M22 13.500h4M9 21.500v4.500h14.500"/></svg>';
  return mark;
};
const ago = (time: number) => new Intl.DateTimeFormat(lang, { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(time);

/** A sketch of the page, so that a template can be recognised without loading the engine. */
function sketch({ blocks }: Template) {
  const page = h("span", { class: "sketch", "aria-hidden": "true" });
  for (const block of blocks.slice(0, 14)) {
    if (!Array.isArray(block)) {
      const table = h("i", { class: "sketch-table", style: { gridTemplateColumns: block.widths.map((width) => `${width}fr`).join(" ") } });
      for (let index = 0; index < block.rows.length * block.widths.length; index++) table.append(h("b", { class: (block.head === "row" && index < block.widths.length) || (block.head === "col" && index % block.widths.length === 0) ? "head" : "" }));
      page.append(table);
    } else {
      const [text, char, para] = block;
      const big = (char?.fontSize ?? 1000) > 1200;
      page.append(h("i", { class: `${big ? "big" : ""} ${para?.alignment === "center" ? "center" : ""}`, style: { width: text ? `${Math.min(94, 14 + text.length * (big ? 4 : 2))}%` : "0" } }));
    }
  }
  return page;
}

export class Home {
  readonly element = h("main", { class: "home" });
  private files: Files;
  private create: (template: Template) => void;
  onBack: (() => void) | null = null;
  onTheme = () => {};
  constructor(files: Files, create: (template: Template) => void) {
    this.files = files;
    this.create = create;
  }

  async show() {
    const words = lang === "ko" ? ["한글 문서를", "바로 고치다"] : ["Edit HWP", "anywhere"];
    const grid = h("h1", { "aria-label": L("한글 문서를 바로 고치다", "Edit HWP anywhere") }, ...words.map((word, row) => h("span", { class: "grid-row", "aria-hidden": "true" }, ...[...word].map((char, index) => h("span", { style: { animationDelay: `${(row * word.length + index) * 45}ms` } }, char === " " ? "" : char)))));
    const list = h("div", { class: "recents" });
    void supplyFonts(["고운바탕"]).catch(() => {});
    const language = h("a", { href: L(`${import.meta.env.BASE_URL}en/`, import.meta.env.BASE_URL), hreflang: L("en", "ko"), lang: L("en", "ko") }, L("English", "한국어"));
    this.element.replaceChildren(
      h("header", { class: "masthead" }, seal(30), h("strong", {}, L("한펜", "Hanpen")), h("span", { class: "grow" }),
        this.onBack && h("button", { type: "button", class: "button small", onclick: this.onBack }, L("문서로 돌아가기", "Back to the document")), language,
        h("button", { type: "button", class: "round", "aria-label": L("밝은 화면, 어두운 화면", "Light or dark theme"), onclick: this.onTheme }, icon("moon", 18))),
      h("section", { class: "hero" },
        h("div", { class: "hero-text" }, grid,
          h("p", {}, isDesktop ? L("HWP와 HWPX를 열고, 고치고, 저장합니다. 문서는 이 기기를 떠나지 않습니다.", "Open, edit and save HWP and HWPX documents. They never leave this device.") : L("HWP와 HWPX를 설치 없이 열고, 고치고, 저장합니다. 문서는 이 기기를 떠나지 않습니다.", "Open, edit and save HWP and HWPX without installing anything. Your documents never leave this device.")),
          h("div", { class: "hero-actions" },
            h("button", { type: "button", class: "button primary large", onclick: () => void this.files.pick() }, icon("open"), L("문서 열기", "Open a document")),
            h("button", { type: "button", class: "button large", onclick: () => this.create(templates[0]) }, icon("plus"), L("새 문서", "New document"))),
          h("small", {}, L("파일을 이 화면에 끌어다 놓아도 됩니다. HWP, HWPX, HML, DOCX, XLSX, XLS, CSV, PDF, MD, TXT", "You can also drop a file anywhere. HWP, HWPX, HML, DOCX, XLSX, XLS, CSV, PDF, MD, TXT"))),
      ),
      list,
      h("section", { class: "shelf" }, h("h2", {}, L("서식으로 시작하기", "Start from a template")),
        h("div", { class: "templates" }, ...templates.map((template) => h("button", { type: "button", class: "template", onclick: () => this.create(template) }, sketch(template), h("strong", {}, template.name), h("small", {}, template.note))))),
      // The names are those of `scripts/pages.mjs`, which makes these pages for the web version.
      ...(isDesktop ? [] : [h("section", { class: "shelf" }, h("h2", {}, L("이런 일도 할 수 있습니다", "What else it does")), h("nav", { class: "guides", "aria-label": L("안내", "Guides") }, ...([["word-to-hwp", L("워드를 한글로", "Word to HWP")], ["excel-to-hwp", L("엑셀 표를 한글로", "Excel to HWP")], ["markdown-to-hwp", L("AI 답변을 한글로", "AI answers to HWP")], ["hwp-to-word", L("한글을 워드로", "HWP to Word")], ["hide-personal-data", L("개인정보 가리기", "Hide personal data")]] as const).map(([path, name]) => h("a", { href: `${import.meta.env.BASE_URL}${L("", "en/")}${path}/` }, name))))]),
      h("footer", {}, h("a", { href: "https://github.com/jwjp/hwpeditor" }, "GitHub"), h("a", { href: "https://jiwon.io/officeviewer/" }, L("읽기 전용 뷰어 Officeview", "Officeview, the read-only viewer")), h("span", {}, L("한글과컴퓨터와 관련이 없는 오픈소스 프로젝트입니다.", "An open-source project, not affiliated with Hancom."))),
    );
    this.element.scrollTop = 0;
    const [drafts, files] = await Promise.all([leftDrafts(), recents()]);
    const refresh = () => void this.show();
    list.replaceChildren(
      ...(drafts.length ? [h("section", { class: "shelf drafts" }, h("h2", {}, L("저장하지 못한 문서", "Unsaved work")), ...drafts.map((draft) => h("div", { class: "draft" }, icon("history"), h("div", {}, h("strong", {}, draft.name || L("제목 없음", "Untitled")), h("small", {}, ago(draft.time))),
        h("button", { type: "button", class: "button primary small", onclick: async () => { if (await this.files.mayLeave()) await this.files.openDraft(draft); } }, L("이어서 쓰기", "Continue")),
        h("button", { type: "button", class: "button small", onclick: () => void dropDraft(draft.id).then(refresh) }, L("버리기", "Discard")))))] : []),
      ...(files.length ? [h("section", { class: "shelf" }, h("h2", {}, L("최근 문서", "Recent documents")), h("div", { class: "recent-grid" }, ...files.map((file) => h("div", { class: "recent-file" },
        h("button", { type: "button", onclick: () => void this.reopen(file) }, file.thumb ? h("img", { src: file.thumb, alt: "" }) : h("span", { class: "sketch" }), h("strong", {}, file.name), h("small", {}, ago(file.time))),
        h("button", { type: "button", class: "round", "aria-label": L(`‘${file.name}’을 목록에서 지우기`, `Remove “${file.name}” from the list`), onclick: () => void forget(file.name).then(refresh) }, icon("close", 14))))))] : []));
  }
  private async reopen(recent: Recent) {
    if (!(await this.files.mayLeave())) return;
    try {
      if (recent.handle) {
        if (recent.handle.requestPermission && (await recent.handle.requestPermission({ mode: "read" })) !== "granted") return;
        const file = await recent.handle.getFile();
        await this.files.open(new Uint8Array(await file.arrayBuffer()), file.name, recent.handle);
      } else if (recent.bytes) await this.files.open(recent.bytes, recent.name);
      else toast(L("이 문서는 파일에서 다시 열어 주세요", "Please open this document from its file again"));
    } catch {
      toast(L("파일을 찾을 수 없습니다. 옮기거나 지웠을 수 있습니다.", "The file was not found. It may have been moved or deleted."), { kind: "error" });
    }
  }
}
