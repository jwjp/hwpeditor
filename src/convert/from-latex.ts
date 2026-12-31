// Turns LaTeX into Hangul's equation script, the other way around from `equation.ts`.
const SAME = new Set("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega sin cos tan cot sec csc log ln exp det lim max min times div int oint sum prod subset supset cup cap forall exists partial bar vec hat dot ddot tilde approx equiv because therefore prime".split(" "));
const OTHER: Record<string, string> = {
  pm: "+-", mp: "-+", le: "<=", leq: "<=", ge: ">=", geq: ">=", ne: "!=", neq: "!=", to: "->", rightarrow: "->", longrightarrow: "->", leftarrow: "<-", gets: "<-", Rightarrow: "RARROW", Leftarrow: "LARROW", leftrightarrow: "lrarrow", Leftrightarrow: "LRARROW", iff: "LRARROW", implies: "RARROW",
  infty: "inf", cdot: "cdot", cdots: "cdots", ldots: "ldots", dots: "ldots", vdots: "vdots", ddots: "ddots", in: "in", notin: "notin", nabla: "nabla", iint: "dint", iiint: "tint", overline: "bar", widehat: "hat", widetilde: "tilde", overrightarrow: "vec", underline: "under",
  bigcup: "union", bigcap: "inter", emptyset: "emptyset", varnothing: "emptyset", varepsilon: "varepsilon", varphi: "varphi", vartheta: "vartheta", sim: "sim", simeq: "simeq", cong: "cong", propto: "propto", perp: "bot", parallel: "parallel", angle: "angle", circ: "circ", degree: "deg", ast: "ast", star: "star",
  subseteq: "subseteq", supseteq: "supseteq", land: "wedge", wedge: "wedge", lor: "vee", vee: "vee", neg: "neg", lnot: "neg", oplus: "oplus", otimes: "otimes", hbar: "hbar", ell: "ell", Re: "Re", Im: "Im", langle: "langle", rangle: "rangle", lfloor: "lfloor", rfloor: "rfloor", lceil: "lceil", rceil: "rceil",
  quad: "~~", qquad: "~~~~", ",": "`", ":": "`", ";": "~", " ": "~", "!": "", "{": "lbrace", "}": "rbrace", "|": "DLINE", "%": "%", "#": "\"#\"", "&": "\"&\"", "$": "\"$\"", _: "\"_\"", lbrace: "lbrace", rbrace: "rbrace", vert: "|", Vert: "DLINE", mid: "|", backslash: "\"\\\"",
};
const GRIDS: Record<string, string> = { matrix: "matrix", smallmatrix: "matrix", pmatrix: "pmatrix", bmatrix: "bmatrix", vmatrix: "dmatrix", cases: "cases", array: "matrix" };
const SKIPPED = new Set(["displaystyle", "textstyle", "limits", "nolimits", "nonumber", "notag", "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr"]);
const TEXTS = new Set(["text", "textrm", "textbf", "textit", "mbox", "operatorname"]);
const FONTS: Record<string, string> = { mathrm: "rm", mathbf: "bold", boldsymbol: "bold", mathit: "it", mathbb: "bold", mathcal: "it", mathsf: "rm" };

export function fromLatex(tex: string): string {
  const tokens = tex.replace(/(?<!\\)%.*$/gm, "").match(/\\[A-Za-z]+\*?|\\[^]|\s+|\d+(?:\.\d+)?|[^]/g) ?? [];
  let at = 0;
  const skip = () => { while (tokens[at] !== undefined && !tokens[at].trim()) at++; };
  /** The text of a group as it stands. */
  const words = () => {
    skip();
    if (tokens[at] !== "{") return tokens[at++] ?? "";
    let text = "";
    for (let depth = 0; at < tokens.length;) {
      const token = tokens[at++];
      if (token === "{" && depth++ === 0) continue;
      if (token === "}" && --depth === 0) break;
      text += /^\\[^A-Za-z]$/.test(token) ? token[1] : token;
    }
    return text;
  };
  const group = () => { skip(); const inner = one(); return /^\{[^]*\}$/.test(inner) ? inner : `{${inner}}`; };
  function grid(name: string): string {
    if (name === "array") { skip(); if (tokens[at] === "{") words(); }
    const body = many(`\\end`);
    at++;
    words();
    const rows = body.replace(/(?:\s*#\s*)+$/, "");
    const plainName = name.replace(/\*$/, "");
    if (GRIDS[plainName]) return `{${GRIDS[plainName]}{${rows}}}`;
    return rows.includes("#") ? `{eqalign{${rows}}}` : rows.replace(/&/g, " ");
  }
  function one(): string {
    skip();
    const token = tokens[at++];
    if (token === undefined) return "";
    if (token === "{") { const inner = many("}"); at++; return `{${inner}}`; }
    if (token[0] !== "\\") return /[가-힣]/.test(token) ? `"${token}"` : token;
    const name = token.slice(1);
    if (name === "\\") { skip(); if (tokens[at] === "[") while (at < tokens.length && tokens[at++] !== "]"); return "#"; }
    if (/^[dt]?frac$|^cfrac$/.test(name)) { const top = group(); return `{${top} over ${group()}}`; }
    if (/^[dt]?binom$/.test(name)) { const top = group(); return `{left ( ${`{${top} atop ${group()}}`} right )}`; }
    if (name === "sqrt") {
      skip();
      if (tokens[at] !== "[") return `sqrt ${group()}`;
      at++;
      const degree = many("]");
      at++;
      return `root {${degree}} of ${group()}`;
    }
    if (name === "left" || name === "right" || name === "middle") {
      skip();
      const side = tokens[at++] ?? ".";
      return `${name === "middle" ? "" : `${name} `}${side === "." ? "." : side[0] === "\\" ? (OTHER[side.slice(1)] ?? "") : side}`;
    }
    if (name === "begin") return grid(words());
    if (TEXTS.has(name)) return `"${words().replace(/"/g, "")}"`;
    if (FONTS[name]) return `{${FONTS[name]} ${group()}}`;
    if (name === "tag") { words(); return ""; }
    if (name === "pmod") return `(mod ${group()})`;
    if (SKIPPED.has(name)) return "";
    if (name in OTHER) return OTHER[name];
    if (SAME.has(name)) return name;
    // Capital Greek letters are written in capitals.
    if (SAME.has(name.toLowerCase())) return name.toUpperCase();
    return name;
  }
  function many(end?: string): string {
    const parts: string[] = [];
    for (skip(); at < tokens.length && tokens[at] !== end; skip()) {
      const token = tokens[at];
      if (token === "^" || token === "_") {
        at++;
        const script = group();
        parts.push(script === "{circ}" ? "deg" : `${token}${script}`);
      } else if (token === "'") { at++; parts.push("prime"); }
      else { const part = one(); if (part) parts.push(part); }
    }
    return parts.join(" ").replace(/ ([\^_]\{)/g, "$1").trim();
  }
  let script = many();
  // A closing brace too many ends the group early; the rest is kept.
  while (at < tokens.length) { at++; script += ` ${many()}`; }
  return script.trim();
}
