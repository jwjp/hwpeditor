/** The parts of SheetJS that are used here. */
export interface SheetCell { t: string; v?: string | number | boolean; w?: string; z?: string | number; f?: string }
export interface SheetArea { s: { r: number; c: number }; e: { r: number; c: number } }
export interface WorkSheet { "!data"?: (SheetCell | undefined)[][]; "!merges"?: SheetArea[]; "!cols"?: ({ wpx?: number; hidden?: boolean } | undefined)[]; "!rows"?: ({ hidden?: boolean } | undefined)[]; "!fullref"?: string; "!ref"?: string; "!type"?: string }
export interface WorkBook { SheetNames: string[]; Sheets: Record<string, WorkSheet>; Workbook?: { Sheets?: { Hidden?: number }[]; WBProps?: { date1904?: boolean } } }
declare const XLSX: { read(data: Uint8Array, options: Record<string, unknown>): WorkBook };
export default XLSX;
