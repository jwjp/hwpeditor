// Turns Hangul's equation script into LaTeX. Names that LaTeX knows as well only need a backslash.
const SAME = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega sin cos tan cot sec csc log ln lim max min times div cdot partial nabla int oint sum prod subset supset cup cap forall exists".split(" ");
const OTHER: Record<string, string> = {
  "+-": "\\pm", "-+": "\\mp", "<=": "\\le", ">=": "\\ge", "!=": "\\ne", "->": "\\to", "<-": "\\leftarrow", inf: "\\infty", infinity: "\\infty", geq: "\\ge", leq: "\\le", neq: "\\ne", approx: "\\approx", equiv: "\\equiv", dint: "\\iint", tint: "\\iiint",
  rarrow: "\\to", larrow: "\\leftarrow", rightarrow: "\\to", leftarrow: "\\leftarrow", cdots: "\\cdots", ldots: "\\ldots", in: "\\in", notin: "\\notin", therefore: "\\therefore", because: "\\because", deg: "^\\circ", "~": "\\ ", "`": "\\,", union: "\\cup", inter: "\\cap",
};
const ONE: Record<string, string> = { sqrt: "\\sqrt", bar: "\\overline", vec: "\\vec", hat: "\\hat", dot: "\\dot", ddot: "\\ddot", tilde: "\\tilde", under: "\\underline", overline: "\\overline" };
const GRID: Record<string, string> = { matrix: "matrix", pmatrix: "pmatrix", bmatrix: "bmatrix", dmatrix: "vmatrix", cases: "cases", pile: "matrix", eqalign: "aligned" };

export function toLatex(script: string): string {
  const tokens = script.match(/"[^"]*"|\+-|-\+|<=|>=|!=|->|<-|[A-Za-z]+|\d+(?:\.\d+)?|\s+|[^]/g)?.filter((token) => token.trim()) ?? [];
  let at = 0;
  const inner = (part: string) => (/^\{[^]*\}$/.test(part) ? part : `{${part}}`);
  function one(): string {
    const token = tokens[at++];
    if (token === undefined) return "";
    const name = token.toLowerCase();
    if (token === "{") { const body = many("}"); at++; return `{${body}}`; }
    if (token[0] === '"') return `\\text{${token.slice(1, -1)}}`;
    if (name === "root") { const degree = one(); if (tokens[at]?.toLowerCase() === "of") at++; return `\\sqrt[${degree.replace(/^\{|\}$/g, "")}]${inner(one())}`; }
    if (ONE[name]) return ONE[name] + inner(one());
    if (GRID[name] && tokens[at] === "{") {
      at++;
      const body = many("}").replace(/ ?# ?/g, " \\\\ ").replace(/ ?& ?/g, " & ");
      at++;
      return `\\begin{${GRID[name]}}${body}\\end{${GRID[name]}}`;
    }
    if (name === "left" || name === "right") {
      const side = tokens[at++] ?? ".";
      return `\\${name}${"{}".includes(side) ? `\\${side}` : side}`;
    }
    if (["rm", "it", "bold"].includes(name)) return "";
    if (OTHER[name]) return OTHER[name];
    if (SAME.includes(name)) return token === token.toUpperCase() && token.length > 1 ? `\\${token[0]}${name.slice(1)}` : `\\${name}`;
    return "%$".includes(token) ? `\\${token}` : token;
  }
  function many(end?: string): string {
    const parts: string[] = [];
    while (at < tokens.length && tokens[at] !== end) {
      const token = tokens[at].toLowerCase();
      if (token === "over" || token === "atop") { at++; const top = parts.pop() ?? ""; parts.push(`\\frac${inner(top)}${inner(one())}`); }
      else if (token === "^" || token === "_" || token === "sup" || token === "sub" || token === "from" || token === "to") { at++; const base = parts.pop() ?? ""; parts.push(`${base}${["^", "sup", "to"].includes(token) ? "^" : "_"}${inner(one())}`); }
      else { const part = one(); if (part) parts.push(part); }
    }
    return parts.join(" ");
  }
  return many();
}
