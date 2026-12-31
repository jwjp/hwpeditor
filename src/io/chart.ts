// Charts from the numbers of a table. They are drawn as pictures, which every program shows the same way.

export type Form = "column" | "bar" | "line" | "pie";
export interface Series { name: string; values: (number | null)[] }
export interface ChartData { labels: string[]; series: Series[]; unit: string }

const TOTAL = /^(총|합|소)?\s*(계|합계|총계|소계|total|sum)$/i;
/** Reads numbers as they stand in reports: with commas, units, and △ or brackets for losses. */
export function numberOf(text: string): { value: number; unit: string } | null {
  const match = /^([-−–△▲(]?)\s*([₩$€¥]?)\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)\s*([%％‰]|[가-힣A-Za-z㎡㎏㎞℃/]{1,6})?\s*(\)?)$/.exec(text.trim());
  if (!match || (match[1] === "(") !== (match[5] === ")")) return null;
  return { value: Number(match[3].replace(/,/g, "")) * (match[1] ? -1 : 1), unit: match[4] ?? match[2] };
}
/** Takes rows of text apart. The first column names the rows and the first row the columns, unless they hold numbers only. */
export function chartData(rows: string[][], turned = false, totals = false): ChartData | null {
  let grid = rows.filter((row) => row.some((text) => text.trim()));
  if (turned) grid = Array.from({ length: Math.max(0, ...grid.map((row) => row.length)) }, (_, col) => grid.map((row) => row[col] ?? ""));
  if (!grid.length) return null;
  const width = Math.max(...grid.map((row) => row.length));
  if (width < 2) return null;
  // Years and the like in the first row are names, although they look like numbers.
  const names = (list: string[]) => list.some((text) => !numberOf(text)) || list.every((text) => /^(19|20)\d\d\s*(년|학년도|년도)?$/.test(text.trim()));
  const head = grid.length > 1 && (names(grid[0].slice(1)) || !grid[0][0].trim()) ? grid[0] : null;
  const body = (head ? grid.slice(1) : grid).filter((row) => totals || !TOTAL.test((row[0] ?? "").trim()));
  const units = new Map<string, number>();
  const series: Series[] = [];
  for (let col = 1; col < width; col++) {
    const name = head?.[col]?.replace(/\s+/g, " ").trim() || String(col);
    if (!totals && TOTAL.test(name)) continue;
    const values = body.map((row) => { const one = numberOf(row[col] ?? ""); if (one?.unit) units.set(one.unit, (units.get(one.unit) ?? 0) + 1); return one?.value ?? null; });
    if (values.some((value) => value !== null)) series.push({ name, values });
  }
  if (!series.length || !body.length) return null;
  const count = series.reduce((sum, { values }) => sum + values.filter((value) => value !== null).length, 0);
  return { labels: body.map((row) => (row[0] ?? "").replace(/\s+/g, " ").trim()), series, unit: units.size === 1 && [...units.values()][0] === count ? [...units.keys()][0].replace("％", "%") : "" };
}

/** Steps of an axis that are easy to read, with zero among them. */
export function ticks(low: number, high: number, count = 5): number[] {
  [low, high] = [Math.min(0, low), Math.max(0, high)];
  if (low === high) high = 1;
  const rough = (high - low) / count, size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((one) => one * size).find((one) => one >= rough * 0.999)!;
  const all: number[] = [];
  for (let at = Math.floor(low / step + 1e-9); at <= Math.ceil(high / step - 1e-9); at++) all.push(Number((at * step).toPrecision(12)));
  return all;
}

/** Hues whose order keeps neighbours apart for colour-blind readers as well, so it stays fixed. */
export const HUES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const INK = "#191919", SOFT = "#666666", LINE = "#e2e4e8", PAPER = "#ffffff";
const say = (value: number) => value.toLocaleString("ko-KR", { maximumFractionDigits: 2 });

/** What keeps a form from showing the data, if anything does. */
export function misfit(data: ChartData, form: Form): "many" | "parts" | "negative" | null {
  if (data.series.length > HUES.length) return "many";
  if (form !== "pie") return null;
  const { values } = data.series[0];
  if (values.some((value) => (value ?? 0) < 0) || !values.some((value) => (value ?? 0) > 0)) return "negative";
  return values.filter((value) => value).length > HUES.length || data.series.length > 1 ? "parts" : null;
}

/** Draws in points; the canvas may be scaled. Returns the size that was used. */
export function drawChart(context: CanvasRenderingContext2D, data: ChartData, form: Form, title: string, width: number, height: number, font: string) {
  const { labels, series, unit } = data;
  const write = (text: string, x: number, y: number, { size = 9, bold = false, color = INK, align = "left" as CanvasTextAlign, room = Infinity } = {}) => {
    context.font = `${bold ? 600 : 400} ${size}px ${font}`;
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = "middle";
    if (context.measureText(text).width > room) { while (text.length > 1 && context.measureText(`${text}…`).width > room) text = text.slice(0, -1); text += "…"; }
    context.fillText(text, x, y);
    return context.measureText(text).width;
  };
  const measure = (text: string, size = 9) => { context.font = `400 ${size}px ${font}`; return context.measureText(text).width; };
  const rule = (x1: number, y1: number, x2: number, y2: number, color = LINE) => { context.strokeStyle = color; context.lineWidth = 0.75; context.beginPath(); context.moveTo(x1, y1); context.lineTo(x2, y2); context.stroke(); };
  context.fillStyle = PAPER;
  context.fillRect(0, 0, width, height);
  let top = 10;
  if (title) { write(title, width / 2, top + 7, { size: 12, bold: true, align: "center", room: width - 20 }); top += 24; }

  const entries = form === "pie" ? [] : series.length > 1 ? series.map(({ name }) => name) : [];
  if (entries.length) {
    // The names wrap to as many lines as they need.
    const lines: { index: number; name: string; size: number }[][] = [[]];
    let used = 0;
    entries.forEach((name, index) => { const size = Math.min(measure(name), 150) + 24; if (used + size > width - 20 && used) { lines.push([]); used = 0; } lines[lines.length - 1].push({ index, name, size }); used += size; });
    for (const line of lines) {
      let x = (width - line.reduce((sum, { size }) => sum + size, 0)) / 2;
      for (const { index, name, size } of line) { context.fillStyle = HUES[index]; context.beginPath(); context.roundRect(x, top + 3, 8, 8, 2); context.fill(); write(name, x + 12, top + 7.5, { color: SOFT, room: 150 }); x += size; }
      top += 15;
    }
    top += 4;
  }

  if (form === "pie") {
    const parts = series[0].values.map((value, index) => ({ value: value ?? 0, name: labels[index] })).filter(({ value }) => value > 0);
    const sum = parts.reduce((all, { value }) => all + value, 0), radius = Math.min((height - top - 14) / 2, width * 0.24), x = width * 0.3, y = top + (height - top) / 2;
    let angle = -Math.PI / 2;
    parts.forEach(({ value }, index) => {
      const to = angle + (value / sum) * Math.PI * 2;
      context.beginPath(); context.moveTo(x, y); context.arc(x, y, radius, angle, to); context.closePath();
      context.fillStyle = HUES[index]; context.fill();
      if (parts.length > 1) { context.strokeStyle = PAPER; context.lineWidth = 2; context.stroke(); }
      angle = to;
    });
    // The parts are named beside the circle, where long names have room.
    const step = Math.min(20, (height - top) / parts.length), left = width * 0.58;
    parts.forEach(({ name, value }, index) => {
      const at = y + (index - (parts.length - 1) / 2) * step, share = `${say(Math.round((value / sum) * 1000) / 10)}%`, amount = unit === "%" ? "" : ` (${say(value)}${unit})`;
      context.fillStyle = HUES[index]; context.beginPath(); context.roundRect(left, at - 4, 8, 8, 2); context.fill();
      const size = measure(share + amount);
      write(name || String(index + 1), left + 13, at, { room: width - left - 13 - size - 20 });
      write(share + amount, width - 10, at, { align: "right", color: SOFT });
    });
    return;
  }

  const values = series.flatMap((one) => one.values).filter((value): value is number => value !== null);
  const steps = ticks(Math.min(...values), Math.max(...values)), low = steps[0], high = steps[steps.length - 1];
  const few = series.length === 1 && labels.length <= 12;
  if (unit) { write(`(${unit})`, width - 10, top + 4, { size: 8, color: SOFT, align: "right" }); top += 12; } else top += 6;
  const lying = form === "bar", names = labels.map((name, index) => name || String(index + 1));
  if (lying) {
    const left = Math.min(width * 0.32, Math.max(...names.map((name) => measure(name)))) + 16, right = width - (few ? 46 : 18), bottom = height - 22;
    const place = (value: number) => left + ((value - low) / (high - low)) * (right - left);
    for (const step of steps) { rule(place(step), top, place(step), bottom, step === 0 ? "#9aa0aa" : LINE); write(say(step), place(step), bottom + 10, { size: 8, color: SOFT, align: "center" }); }
    const band = (bottom - top) / names.length, thick = Math.min(24, (band * 0.72) / series.length);
    names.forEach((name, row) => {
      const middle = top + band * (row + 0.5);
      write(name, left - 8, middle, { align: "right", room: left - 14 });
      series.forEach((one, index) => {
        const value = one.values[row];
        if (value === null) return;
        const y = middle + (index - series.length / 2) * thick, from = place(0), to = place(value), round = Math.min(3, Math.abs(to - from) / 2, thick / 2);
        context.fillStyle = HUES[index]; context.beginPath();
        context.roundRect(Math.min(from, to), y + (series.length > 1 ? 0.75 : 0), Math.abs(to - from), thick - (series.length > 1 ? 1.5 : 0), value < 0 ? [round, 0, 0, round] : [0, round, round, 0]); context.fill();
        if (few) write(say(value), to + (value < 0 ? -4 : 4), middle, { size: 8.5, align: value < 0 ? "right" : "left" });
      });
    });
    return;
  }
  const left = Math.max(...steps.map((step) => measure(say(step), 8))) + 16, right = width - 14, bottom = height - 24;
  const place = (value: number) => bottom - ((value - low) / (high - low)) * (bottom - top);
  for (const step of steps) { rule(left, place(step), right, place(step), step === 0 ? "#9aa0aa" : LINE); write(say(step), left - 6, place(step), { size: 8, color: SOFT, align: "right" }); }
  const band = (right - left) / names.length, widest = Math.max(...names.map((name) => measure(name)));
  // Names that do not fit side by side are thinned out in lines, where the ones between can be told, and cut elsewhere.
  const every = form === "line" ? Math.max(1, Math.ceil((widest + 8) / band)) : 1;
  names.forEach((name, col) => { if (col % every === 0) write(name, left + band * (col + 0.5), bottom + 12, { align: "center", room: band * every - 4 }); });
  if (form === "column") {
    const thick = Math.min(24, (band * 0.72) / series.length);
    series.forEach((one, index) => one.values.forEach((value, col) => {
      if (value === null) return;
      const middle = left + band * (col + 0.5), x = middle + (index - series.length / 2) * thick, from = place(0), to = place(value), round = Math.min(3, Math.abs(to - from) / 2, thick / 2);
      context.fillStyle = HUES[index]; context.beginPath();
      context.roundRect(x + (series.length > 1 ? 0.75 : 0), Math.min(from, to), thick - (series.length > 1 ? 1.5 : 0), Math.abs(to - from), value < 0 ? [0, 0, round, round] : [round, round, 0, 0]); context.fill();
      if (few) write(say(value), middle, to + (value < 0 ? 7 : -7), { size: 8.5, align: "center", room: band });
    }));
    return;
  }
  series.forEach((one, index) => {
    context.strokeStyle = HUES[index]; context.lineWidth = 2; context.lineJoin = context.lineCap = "round";
    context.beginPath();
    let drawing = false;
    one.values.forEach((value, col) => { if (value === null) { drawing = false; return; } const x = left + band * (col + 0.5); if (drawing) context.lineTo(x, place(value)); else context.moveTo(x, place(value)); drawing = true; });
    context.stroke();
    if (names.length <= 24) one.values.forEach((value, col) => {
      if (value === null) return;
      const x = left + band * (col + 0.5);
      context.beginPath(); context.arc(x, place(value), 4, 0, Math.PI * 2); context.fillStyle = HUES[index]; context.fill(); context.strokeStyle = PAPER; context.lineWidth = 1.5; context.stroke();
      if (few) write(say(value), x, place(value) - 11, { size: 8.5, align: "center" });
    });
  });
}

/** The chart in words, for readers who cannot see it. */
const describe = ({ labels, series, unit }: ChartData) => series.map(({ name, values }) => `${series.length > 1 ? `${name}: ` : ""}${values.map((value, index) => (value === null ? "" : `${labels[index]} ${say(value)}${unit}`)).filter(Boolean).join(", ")}`).join("; ");

/** What is needed to draw a chart again. `part` names the rows and columns of the table, if not all were taken. */
export interface Recipe { form: Form; title: string; turned: boolean; totals: boolean; part: { r0: number; c0: number; r1: number; c1: number } | null }
const FORMS: Record<Form, [string, string]> = { column: ["세로 막대 차트", "Column chart"], bar: ["가로 막대 차트", "Bar chart"], line: ["꺾은선 차트", "Line chart"], pie: ["원 차트", "Pie chart"] };
/**
 * The description of the picture. It tells people what the chart shows, and it is the only thing that stays with
 * the picture in every format, so the way to draw it again is written there as well, in plain words.
 */
export function caption(data: ChartData, { form, title, turned, totals, part }: Recipe, korean: boolean): string {
  const at = korean ? 0 : 1;
  const notes = [part && [`표의 ${part.r0 + 1}~${part.r1 + 1}줄 ${part.c0 + 1}~${part.c1 + 1}칸`, `rows ${part.r0 + 1}~${part.r1 + 1} columns ${part.c0 + 1}~${part.c1 + 1} of the table`][at], turned && ["줄과 칸 바꿈", "rows and columns swapped"][at], totals && ["합계 포함", "with totals"][at]].filter(Boolean);
  return `${FORMS[form][at]}${title ? ` 「${title.replace(/[「」]/g, "")}」` : ""}${notes.length ? ` (${notes.join(", ")})` : ""}: ${describe(data)}`.slice(0, 1000);
}
export function readCaption(text: string): Recipe | null {
  const form = (Object.keys(FORMS) as Form[]).find((one) => FORMS[one].some((name) => text.startsWith(name)));
  if (!form) return null;
  const match = /^[^「(:]+?(?: 「([^「」]*)」)?(?: \(([^()]*)\))?: /.exec(text);
  if (!match) return null;
  const notes = match[2] ?? "", part = /(\d+)~(\d+)줄 (\d+)~(\d+)칸|rows (\d+)~(\d+) columns (\d+)~(\d+)/.exec(notes)?.slice(1).filter(Boolean).map((one) => Number(one) - 1);
  return { form, title: match[1] ?? "", turned: /줄과 칸 바꿈|swapped/.test(notes), totals: /합계 포함|with totals/.test(notes), part: part ? { r0: part[0], r1: part[1], c0: part[2], c1: part[3] } : null };
}
/** How many of the names in a chart's description also stand in a table, from 0 to 1. */
export function likeness(text: string, rows: string[][], recipe: Recipe): number {
  const data = chartData(rows, recipe.turned, recipe.totals);
  if (!data) return 0;
  const names = [...data.labels, ...(data.series.length > 1 ? data.series.map(({ name }) => name) : [])].filter(Boolean);
  return names.length ? names.filter((name) => text.includes(name)).length / names.length : 0;
}
