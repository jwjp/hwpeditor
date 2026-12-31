export interface Node { tag: string; attrs: Record<string, string>; children: (Node | string)[] }

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–", middot: "·", bull: "•", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", times: "×", rarr: "→", larr: "←" };
const character = (code: number) => (code <= 0x10ffff ? String.fromCodePoint(code) : "");
export const decode = (text: string) => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, name: string) =>
  name[0] === "#" ? character(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : NAMED[name] ?? all);
/** Characters that XML cannot hold are left out. */
export const encode = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);

/** Reads the well-formed XML that the engine writes. Names lose their prefix. */
export function parseXml(xml: string): Node {
  const root: Node = { tag: "", attrs: {}, children: [] };
  const stack = [root];
  const pattern = /<(?:\?[\s\S]*?\?|!--[\s\S]*?--|(\/)?([\w.-]+:)?([\w.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?)>|([^<]+)/g;
  for (const [, close, , tag, attrs, empty, text] of xml.matchAll(pattern)) {
    const top = stack[stack.length - 1];
    if (text !== undefined) top.children.push(decode(text));
    else if (close) { if (stack.length > 1) stack.pop(); }
    else if (tag) {
      const node: Node = { tag, attrs: {}, children: [] };
      for (const [, name, one, two] of attrs.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[name.replace(/^.*:/, "")] = decode(one ?? two);
      top.children.push(node);
      if (!empty) stack.push(node);
    }
  }
  return root;
}
export const elements = (node: Node | undefined) => (node?.children ?? []).filter((child): child is Node => typeof child !== "string");
export const child = (node: Node | undefined, tag: string) => elements(node).find((one) => one.tag === tag);
export const all = (node: Node | undefined, tag: string): Node[] => elements(node).flatMap((one) => (one.tag === tag ? [one, ...all(one, tag)] : all(one, tag)));
export const textOf = (node: Node | undefined): string => (node?.children ?? []).map((one) => (typeof one === "string" ? one : textOf(one))).join("");
