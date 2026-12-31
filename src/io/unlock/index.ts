import { openOle } from "./ole.mjs";
import { unlockOffice } from "./office.mjs";
import { protectionOf, unlockXls } from "./xls.mjs";

// The other files of this folder come from Sheetview (https://github.com/jwjp/sheetviewer), where they are tested too.

/** Excel uses this password for files that are encrypted but open for everyone. */
export const OPEN_TO_ALL = "VelvetSweatshop";

/** How a file of Word, Excel or PowerPoint is protected, or null. */
export function lockOf(bytes: Uint8Array): "office" | "xls" | null {
  const file = openOle(bytes);
  if (!file) return null;
  if (file.has("EncryptedPackage")) return "office";
  return (file.has("Workbook") || file.has("Book")) && protectionOf(file) ? "xls" : null;
}
/** The file without its protection, "wrong" if the password does not fit, or "unsupported". */
export function open(bytes: Uint8Array, kind: "office" | "xls", password: string): Uint8Array | "wrong" | "unsupported" {
  try { return new Uint8Array(kind === "xls" ? unlockXls(bytes, password) : unlockOffice(bytes, password)); } catch (error) { return (error as { code?: string }).code === "wrong" ? "wrong" : "unsupported"; }
}
