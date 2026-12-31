import type { OleFile } from "./ole.mjs";
export function protectionOf(file: OleFile): object | null;
export function unlockXls(bytes: Uint8Array, password: string): Uint8Array;
