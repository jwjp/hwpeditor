import { zipSync } from "fflate";
import { toLatex } from "./equation.ts";
import type { Block, Inline, Model, Para, Table } from "./model.ts";

const escape = (text: string) => text.replace(/[\\`*_[\]<>|~$]/g, "\\$&");
const entity = (text: string) => text.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]!);

export function toMarkdown(model: Model): { text: string; images: Record<string, Uint8Array> } {
  const images: Record<string, Uint8Array> = {};
  const notes: string[] = [];

  function inlines(list: Inline[], html: boolean, bold = true): string {
    return list.map((one) => {
      switch (one.kind) {
        case "text": {
          // Marks must touch the words, so the spaces stay outside.
          const [, before, text, after] = /^(\s*)([^]*?)(\s*)$/.exec(one.text)!;
          const { char } = one;
          if (!text) return one.text.replace(/\n/g, html ? "<br>" : "  \n");
          let out = (html ? entity(text) : escape(text)).replace(/\t/g, " ").replace(/\n/g, html ? "<br>" : "  \n");
          const wrap = (on: boolean, mark: string, tag: string) => { if (on) out = html ? `<${tag}>${out}</${tag}>` : `${mark}${out}${mark}`; };
          wrap(char.bold && bold, "**", "strong");
          wrap(char.italic, "*", "em");
          wrap(char.strike, "~~", "del");
          if (char.sup || char.sub) out = `<${char.sup ? "sup" : "sub"}>${out}</${char.sup ? "sup" : "sub"}>`;
          if (one.link && /^(https?|mailto|ftp):/i.test(one.link)) out = html ? `<a href="${entity(one.link).replace(/"/g, "&quot;")}">${out}</a>` : `[${out}](${one.link.replace(/[()\s]/g, encodeURIComponent)})`;
          return before + out + after;
        }
        case "image": {
          let name = one.name;
          for (let count = 2; images[name] && images[name] !== one.bytes; count++) name = one.name.replace(/(\.\w+)?$/, `-${count}$1`);
          images[name] = one.bytes;
          return html ? `<img src="images/${name}" alt="${entity(one.alt)}">` : `![${escape(one.alt)}](images/${name})`;
        }
        case "equation": return `$${toLatex(one.script)}$`;
        case "note": {
          const at = notes.push("");
          notes[at - 1] = `[^${at}]: ${blocks(one.blocks).trim().replace(/\n/g, "\n    ")}`;
          return `[^${at}]`;
        }
        case "page": return "";
      }
    }).join("");
  }

  const cellText = (list: Block[], html: boolean) => list.map((block) => (block.kind === "para" ? (block.head ? `${block.head.label} ` : "") + inlines(block.inlines, html) : table(block, true))).join("<br>").trim();
  function table(one: Table, nested = false): string {
    if (one.framed) return nested ? cellText(one.cells[0].blocks, true) : blocks(one.cells[0].blocks).trim().split("\n").map((line) => `> ${line}`).join("\n");
    const simple = !nested && one.cells.every(({ rows, cols, blocks: list }) => rows === 1 && cols === 1 && list.every(({ kind }) => kind === "para"));
    const rows = Array.from({ length: one.rows }, (_, row) => one.cells.filter((cell) => cell.row === row).sort((a, b) => a.col - b.col));
    if (simple) {
      const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
      const [head = [], ...rest] = rows.map((cells) => cells.map((cell) => cellText(cell.blocks, false).replace(/ {2}\n/g, "<br>")));
      return [line(head), line(head.map(() => "---")), ...rest.map(line)].join("\n");
    }
    // Merged cells need HTML.
    return `<table>${nested ? "" : "\n"}${rows.map((cells) => `<tr>${cells.map((cell) => `<td${cell.rows > 1 ? ` rowspan="${cell.rows}"` : ""}${cell.cols > 1 ? ` colspan="${cell.cols}"` : ""}>${cellText(cell.blocks, true)}</td>`).join("")}</tr>`).join(nested ? "" : "\n")}${nested ? "" : "\n"}</table>`;
  }

  function paragraph(para: Para): string {
    const text = inlines(para.inlines, false, !para.outline).trim();
    if (!text) return "";
    if (para.outline) return `${"#".repeat(Math.min(6, para.outline))} ${para.head?.label ? `${escape(para.head.label)} ` : ""}${text}`;
    if (para.head) {
      const digits = /^(\d+)[.)]$/.exec(para.head.label);
      return `${"    ".repeat(para.head.level)}${para.head.kind === "bullet" ? "- " : digits ? `${digits[1]}. ` : `- ${para.head.label} `}${text}`;
    }
    // A line that only looks like a list or a heading is kept as it is.
    return text.replace(/^(\d+)([.)])(\s)/, "$1\\$2$3").replace(/^([-+#])(\s)/, "\\$1$2");
  }
  function blocks(list: Block[]): string {
    let out = "";
    let listed = "";
    for (const block of list) {
      const text = block.kind === "para" ? paragraph(block) : table(block);
      if (!text) continue;
      const item = block.kind === "para" && !block.outline ? block.head?.list ?? "" : "";
      out += (out ? (item && listed === item ? "\n" : "\n\n") : "") + text;
      listed = item;
    }
    return out;
  }
  const text = model.sections.map((section) => blocks(section.blocks)).filter(Boolean).join("\n\n");
  return { text: `${[text, ...notes].join("\n\n")}\n`, images };
}

/** One text file, or a ZIP file with the pictures next to it. */
export function packMarkdown(model: Model, name: string): { bytes: Uint8Array; name: string; type: string } {
  const { text, images } = toMarkdown(model);
  const encoded = new TextEncoder().encode(text);
  if (!Object.keys(images).length) return { bytes: encoded, name: `${name}.md`, type: "text/markdown" };
  return { bytes: zipSync({ [`${name}.md`]: encoded, ...Object.fromEntries(Object.entries(images).map(([one, bytes]) => [`images/${one}`, bytes])) }), name: `${name}.zip`, type: "application/zip" };
}
