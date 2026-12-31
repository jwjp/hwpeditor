export interface Step { controlIndex: number; cellIndex: number; cellParaIndex: number }

/**
 * A list of paragraphs that text can be edited in. For cells and text boxes, `path` leads from the
 * body paragraph `para` to the cell; the paragraph index in its last step is always 0.
 */
export type Ctx =
  | { t: "body"; sec: number }
  | { t: "cell"; sec: number; para: number; path: Step[] }
  | { t: "hf"; sec: number; header: boolean; apply: number }
  | { t: "note"; sec: number; para: number; ctl: number };

/** `o` counts characters and the objects between them, like the caret does. */
export interface Pos { ctx: Ctx; p: number; o: number }
export interface Range { ctx: Ctx; a: { p: number; o: number }; b: { p: number; o: number } }

export interface CaretRect { pageIndex: number; x: number; y: number; height: number }
export interface Rect { pageIndex: number; x: number; y: number; width: number; height: number }
export interface PageInfo {
  pageIndex: number; pageNumber?: number; width: number; height: number; sectionIndex: number;
  marginLeft: number; marginRight: number; bodyLeft: number; bodyRight: number; marginTop: number; marginBottom: number;
  columns?: { x: number; width: number }[]; footerArea?: { y: number };
}

/** A table, addressed by a path to its first cell. */
export interface TableRef { sec: number; para: number; path: Step[] }
export interface Cell { cellIdx: number; row: number; col: number; rowSpan: number; colSpan: number; pageIndex: number; x: number; y: number; w: number; h: number }
export interface CellBlock { table: TableRef; r0: number; c0: number; r1: number; c1: number }

export type ObjectType = "table" | "image" | "shape" | "equation" | "group" | "line" | "ole";
export interface ObjectRef {
  type: ObjectType; sec: number; para: number; path: Step[]; ctl: number;
  page: number; x: number; y: number; w: number; h: number; wrap?: string; plane: number; z: number;
}

export interface Line { type: number; width: number; color: string }
export interface CharProps {
  fontFamily?: string; fontSize?: number; bold?: boolean; italic?: boolean; underline?: boolean; strikethrough?: boolean;
  textColor?: string; shadeColor?: string; subscript?: boolean; superscript?: boolean; ratios?: number[]; spacings?: number[];
  relativeSizes?: number[]; charOffsets?: number[]; underlineType?: string; underlineColor?: string; outlineType?: number; shadowType?: number;
  emboss?: boolean; engrave?: boolean; emphasisDot?: number; fontName?: string; underlineShape?: number; kerning?: boolean;
}
export interface ParaProps {
  alignment?: string; lineSpacing?: number; lineSpacingType?: string; marginLeft?: number; marginRight?: number; indent?: number;
  marginLeftRaw?: number; marginRightRaw?: number; indentRaw?: number; spacingBeforeRaw?: number; spacingAfterRaw?: number;
  spacingBefore?: number; spacingAfter?: number; headType?: string; paraLevel?: number; numberingId?: number;
  tabStops?: { position: number; type: number; fill: number }[];
  keepWithNext?: boolean; keepLines?: boolean; widowOrphan?: boolean; pageBreakBefore?: boolean; koreanBreakUnit?: number; englishBreakUnit?: number;
  borderLeft?: Line; borderRight?: Line; borderTop?: Line; borderBottom?: Line; fillType?: string; fillColor?: string;
}
export interface Style { id: number; name: string; englishName: string; type: number }
export interface Heading { level: number; number: string; title: string; page: number; section: number; paragraph: number; cellPath?: Step[] }
export interface Field { fieldId: number; fieldType: string; name: string; guide: string; value: string; cellField: boolean; location: { sectionIndex: number; paraIndex: number; path?: { type: string; controlIndex: number; cellIndex?: number; paraIndex: number }[] }; startCharIdx: number }
export interface Memo { id: number; parentId: number | null; author: string; date: string; text: string; sectionIndex: number; paraIndex: number; startCharIdx: number; endCharIdx: number; path: unknown; page: number; editable: boolean }
export interface Hit { sec: number; para: number; charOffset: number; length: number; cellPath?: Step[]; cellContext?: { parentPara: number; ctrlIdx: number; cellIdx: number; cellPara: number } }
export interface HitTest { sectionIndex: number; paragraphIndex: number; charOffset: number; parentParaIndex?: number; controlIndex?: number; cellIndex?: number; cellParaIndex?: number; cellPath?: Step[]; isTextBox?: boolean; cursorRect?: CaretRect }
