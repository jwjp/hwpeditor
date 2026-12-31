import { Marked, type Token, type Tokens } from "marked";
import { fromLatex } from "./from-latex.ts";
import { edgeOf, GRID, HEADINGS, makePara, makeSection, makeRule, makeText, NO_BOX, plainChar, safeLink, spaceTables, type Block, type Char, type Head, type Inline, type Model, type Table } from "./model.ts";
import { decode } from "./xml.ts";

const PALE = edgeOf("#c9ced6");
const CODE_FILL = "#f4f5f7";

// Formulas and footnotes are additions to Markdown. A dollar sign next to a letter or digit is one for money.
const math = (raw: string, text: string, display: boolean) => ({ type: "math", raw, text: text.trim(), display });
const reader = new Marked({
  gfm: true,
  extensions: [
    { name: "mathBlock", level: "block", start: (src) => src.search(/^(?:\$\$|\\\[)/m), tokenizer(src) {
      const found = /^\$\$([^]+?)\$\$[ \t]*(?:\n|$)/.exec(src) ?? /^\\\[([^]+?)\\\][ \t]*(?:\n|$)/.exec(src);
      return found ? math(found[0], found[1], true) : undefined;
    } },
    { name: "mathInline", level: "inline", start: (src) => src.search(/(?<![\w\\$])\$|\\\(|\\\[/), tokenizer(src) {
      const found = /^\$\$([^$]+?)\$\$/.exec(src) ?? /^\$(?![\s$])((?:\\[^]|[^$\\\n])+?)(?<!\s)\$(?![\w$])/.exec(src) ?? /^\\\(([^]+?)\\\)/.exec(src) ?? /^\\\[([^]+?)\\\]/.exec(src);
      return found ? math(found[0], found[1], false) : undefined;
    } },
    { name: "note", level: "inline", start: (src) => src.indexOf("[^"), tokenizer(src) {
      const found = /^\[\^([^\]\s]+)\](?!:)/.exec(src);
      return found ? { type: "note", raw: found[0], text: found[1] } : undefined;
    } },
  ],
});

const TAGS: Record<string, Partial<Char>> = { b: { bold: true }, strong: { bold: true }, i: { italic: true }, em: { italic: true }, u: { underline: true }, ins: { underline: true }, s: { strike: true }, del: { strike: true }, sup: { sup: true }, sub: { sub: true }, mark: { shade: "#fdf0b3" }, code: { shade: "#eceff3" }, kbd: { shade: "#eceff3" } };
const isBlank = (inlines: Inline[]) => inlines.every((one) => one.kind === "text" && !one.text.trim());

/** `readHtml` turns blocks of HTML into content where a parser for it is at hand. */
export function fromMarkdown(source: string, readHtml?: (html: string) => Block[]): Model {
  const lists: Model["lists"] = new Map();
  let lost = 0;
  const notes = new Map<string, string>();
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^---\n[^]*?\n---\n/, "")
    .replace(/^\[\^([^\]\s]+)\]:[ \t]*(.*(?:\n(?:[ \t]{2,}.*|(?=\n[ \t]{2,}\S)))*)\n?/gm, (_, id: string, body: string) => { notes.set(id, body.replace(/^[ \t]+/gm, "")); return ""; });
  let noteIds = 0;
  const open = new Set<string>();

  function inlines(tokens: Token[] | undefined, char: Char = plainChar, link?: string): Inline[] {
    const out: Inline[] = [];
    let styles: [string, Char][] = [];
    const now = () => styles[styles.length - 1]?.[1] ?? char;
    // A line break in the source is only a space.
    const say = (piece: string) => { const one = decode(piece).replace(/[ \t]*\n[ \t]*/g, " "); if (one) out.push(makeText(one, now(), link)); };
    for (const token of tokens ?? []) {
      switch (token.type) {
        case "text": case "escape": if ("tokens" in token && token.tokens) out.push(...inlines(token.tokens, now(), link)); else say(token.text); break;
        case "strong": out.push(...inlines(token.tokens, { ...now(), bold: true }, link)); break;
        case "em": out.push(...inlines(token.tokens, { ...now(), italic: true }, link)); break;
        case "del": out.push(...inlines(token.tokens, { ...now(), strike: true }, link)); break;
        case "codespan": out.push(makeText(token.text, { ...now(), shade: "#eceff3" }, link)); break;
        case "br": out.push(makeText("\n", now(), link)); break;
        case "link": { const to = safeLink(token.href); out.push(...inlines(token.tokens, to ? { ...now(), color: "#2443a8", underline: true } : now(), to || link)); break; }
        case "image": {
          const data = /^data:image\/[\w.+-]+;base64,([\w+/=\s]+)$/.exec(token.href);
          if (data) out.push({ kind: "image", name: "image", bytes: Uint8Array.from(atob(data[1].replace(/\s/g, "")), (one) => one.charCodeAt(0)), width: 0, height: 0, alt: token.text });
          else {
            // Pictures are not fetched from elsewhere: that would tell others what is being read.
            lost++;
            const to = safeLink(token.href);
            out.push(makeText(`[${token.text || token.href}]`, to ? { ...now(), color: "#2443a8", underline: true } : now(), to || link));
          }
          break;
        }
        case "math": out.push({ kind: "equation", script: fromLatex(token.text), size: now().size || 10, color: "#000000", width: 0, height: 0 }); break;
        case "note": {
          const body = notes.get(token.text);
          if (body === undefined || open.has(token.text)) { say(token.raw); break; }
          open.add(token.text);
          out.push({ kind: "note", end: false, id: ++noteIds, blocks: blocks(reader.lexer(body)) });
          open.delete(token.text);
          break;
        }
        case "checkbox": break;
        case "html": {
          const tag = /^<(\/)?([a-z][a-z\d]*)\b[^>]*?>$/i.exec(token.raw.trim());
          const name = tag?.[2].toLowerCase() ?? "";
          if (name === "br") out.push(makeText("\n", now(), link));
          else if (tag?.[1]) { const from = styles.findLastIndex(([one]) => one === name); if (from >= 0) styles = styles.slice(0, from); }
          else if (TAGS[name]) styles.push([name, { ...now(), ...TAGS[name] }]);
          break;
        }
        default: if ("tokens" in token && token.tokens) out.push(...inlines(token.tokens, now(), link)); else if ("text" in token) say(String(token.text));
      }
    }
    return out;
  }

  /** `left` is the margin of what the block stands in. */
  function list(token: Tokens.List, level: number, left: number): Block[] {
    const id = `m${lists.size}`;
    const depth = Math.min(6, level);
    lists.set(id, token.ordered ? { bullet: null, levels: Array.from({ length: 7 }, (_, index) => ({ format: "DIGIT", text: `^${index + 1}.`, start: index ? 1 : Number(token.start) || 1 })) } : { bullet: ["●", "○", "■"][level % 3], levels: [] });
    return token.items.flatMap((item): Block[] => {
      const head: Head = { kind: token.ordered ? "number" : "bullet", list: id, level: depth, label: token.ordered ? "" : "●" };
      const own: Block[] = [];
      let first = true;
      for (const inner of item.tokens) {
        if (first && (inner.type === "text" || inner.type === "paragraph")) {
          const line = inlines(inner.tokens ?? [inner]);
          if (item.task) line.unshift(makeText(item.checked ? "☑ " : "☐ "));
          own.push(makePara(line, { head: item.task ? null : head, left: left + level * 12, after: 1 }));
        } else if (inner.type === "list") own.push(...list(inner as Tokens.List, level + 1, left));
        else if (inner.type !== "space" && inner.type !== "checkbox") own.push(...blocks([inner], left + (level + 1) * 12));
        if (inner.type !== "space" && inner.type !== "checkbox") first = false;
      }
      return own.length ? own : [makePara([], { head, left: left + level * 12 })];
    });
  }
  function table(token: Tokens.Table): Table {
    const row = (cells: Tokens.TableCell[], at: number, header: boolean) => cells.map((cell, col) => ({
      row: at, col, rows: 1, cols: 1, width: 0, height: 0, header, valign: "CENTER", box: header ? { ...GRID, fill: "#e9edf8" } : GRID,
      blocks: [makePara(inlines(cell.tokens, header ? { ...plainChar, bold: true } : plainChar), { align: header && !token.align[col] ? "CENTER" : ({ center: "CENTER", right: "RIGHT", left: "LEFT" } as Record<string, string>)[token.align[col] ?? ""] ?? "LEFT" })],
    }));
    return { kind: "table", rows: token.rows.length + 1, cols: token.header.length, align: "LEFT", framed: false, gap: 6, cells: [row(token.header, 0, true), ...token.rows.map((cells, index) => row(cells, index + 1, false))].flat() };
  }
  const code = (lines: string): Table => ({ kind: "table", rows: 1, cols: 1, align: "LEFT", framed: true, gap: 6, cells: [{ row: 0, col: 0, rows: 1, cols: 1, width: 0, height: 0, valign: "CENTER", header: false, box: { left: PALE, right: PALE, top: PALE, bottom: PALE, fill: CODE_FILL }, blocks: lines.replace(/\n$/, "").split("\n").map((line) => makePara(line ? [makeText(line, { ...plainChar, size: 9 })] : [], { align: "LEFT", line: { exact: false, value: 140 } })) }] });

  function blocks(tokens: Token[], left = 0): Block[] {
    const out: Block[] = [];
    for (const token of tokens) {
      switch (token.type) {
        case "heading": {
          const char: Char = { ...plainChar, bold: true, size: HEADINGS[token.depth - 1] };
          out.push(makePara(inlines(token.tokens, char), { char, outline: token.depth, align: "LEFT", left, before: token.depth < 3 ? 12 : 9, after: 4, keepNext: true }));
          break;
        }
        case "paragraph": case "text": { const line = inlines(token.tokens ?? [token]); if (!isBlank(line)) out.push(makePara(line, { left, after: 4 })); break; }
        case "mathBlock": case "math": out.push(makePara([{ kind: "equation", script: fromLatex(token.text), size: 11, color: "#000000", width: 0, height: 0 }], { align: "CENTER", before: 3, after: 5 })); break;
        case "list": out.push(...list(token as Tokens.List, 0, left)); break;
        case "table": out.push(table(token as Tokens.Table)); break;
        case "code": out.push(code(token.text)); break;
        case "hr": out.push(makeRule(left)); break;
        case "blockquote":
          out.push(...blocks(token.tokens ?? [], left + 12).map((block): Block => (block.kind === "para" && !block.head && !block.outline ? { ...block, box: { ...NO_BOX, left: edgeOf("#a9b2bf", 1.5) } } : block)));
          break;
        case "html": {
          if (/^\s*<!--/.test(token.text)) break;
          const read = readHtml?.(token.text) ?? [];
          if (read.length) out.push(...read);
          else { const piece = decode(token.text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).trim(); if (piece) out.push(makePara([makeText(piece)], { left, after: 4 })); }
          break;
        }
        case "space": case "def": break;
        default: if ("tokens" in token && token.tokens) out.push(...blocks(token.tokens, left));
      }
    }
    return spaceTables(out);
  }
  const content = blocks(reader.lexer(text));
  return { sections: [makeSection(content.length ? content : [makePara([])])], lists, memos: [], lost };
}
