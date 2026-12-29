import type { Editor } from "../editor/editor.ts";
import { L } from "../i18n.ts";
import { toast } from "../ui/kit.ts";
import { h } from "../util.ts";

/** Pages as SVG elements. Text stays text, so PDFs made from them can be searched. */
function pageSvg(svg: string): Element | null {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (parsed.nodeName !== "svg") return null;
  // The drawing comes from the engine, but texts and links in it come from the document.
  parsed.querySelectorAll("script, foreignObject, iframe, a").forEach((element) => element.replaceWith(...(element.nodeName === "a" ? element.childNodes : [])));
  for (const element of [parsed, ...parsed.querySelectorAll("*")]) {
    for (const { name, value } of [...element.attributes]) {
      if (/^on/i.test(name) || (/href$/i.test(name) && !/^(#|data:image\/)/i.test(value.trim()))) element.removeAttribute(name);
    }
  }
  return document.importNode(parsed, true);
}

export async function printDocument(editor: Editor) {
  editor.settle();
  document.querySelector(".print")?.remove();
  const pages = editor.doc.pages();
  const holder = h("div", { class: "print" });
  const sizes = new Map<string, string>();
  const rules: string[] = [];
  const prefix: string[] = [];
  pages.forEach(({ width, height }, index) => {
    const size = `${width}x${height}`;
    if (!sizes.has(size)) {
      sizes.set(size, `p${sizes.size}`);
      rules.push(`@page ${sizes.get(size)} { size: ${width}px ${height}px; margin: 0 }`);
    }
    let svg = editor.doc.raw.renderPageSvgWithProfile(index, "print");
    // Names inside a page repeat on the next one.
    const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id);
    if (ids.length) {
      svg = svg.replace(/\bid="([^"]+)"/g, `id="g${index}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#g${index}-$1)`).replace(/href="#([^"]+)"/g, `href="#g${index}-$1"`);
      prefix.push(...ids);
    }
    const element = pageSvg(svg);
    if (!element) return;
    holder.append(h("div", { class: "sheet", style: { width: `${width}px`, height: `${height}px`, page: sizes.get(size)! } as never }, element));
  });
  holder.prepend(h("style", {}, rules.join("\n")));
  document.body.append(holder);
  toast(L("인쇄 창에서 ‘PDF로 저장’을 고르면 PDF가 됩니다", "Choose “Save as PDF” in the print window to get a PDF"));
  // Pieces of fonts that were not on the screen yet.
  await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 4000))]);
  const title = document.title;
  document.title = editor.name.replace(/\.\w+$/, "");
  addEventListener("afterprint", () => { holder.remove(); document.title = title; }, { once: true });
  print();
}
