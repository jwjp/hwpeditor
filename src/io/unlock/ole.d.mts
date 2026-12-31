export interface OleFile { has(name: string): boolean; read(name: string): Uint8Array | null }
export function openOle(bytes: Uint8Array): OleFile | null;
