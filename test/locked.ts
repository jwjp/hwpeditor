import { createCipheriv, createHash, randomBytes } from "node:crypto";
import XLSX from "../src/vendor/xlsx.js";

const lib = XLSX as never as { CFB: { utils: { cfb_new(): object; cfb_add(file: object, name: string, data: Buffer): void }; write(file: object, options: object): Uint8Array }; utils: { aoa_to_sheet(rows: unknown[][]): Record<string, unknown>; book_new(): object; book_append_sheet(book: object, sheet: object, name: string): void }; write(book: object, options: object): Uint8Array };

const sha = (...parts: Uint8Array[]) => createHash("sha512").update(Buffer.concat(parts)).digest();
const word = (value: number) => { const out = Buffer.alloc(4); out.writeUInt32LE(value); return out; };
function encrypt(key: Buffer, iv: Buffer, data: Uint8Array) {
  const cipher = createCipheriv("aes-256-cbc", key, iv).setAutoPadding(false);
  return Buffer.concat([cipher.update(Buffer.concat([data, Buffer.alloc((16 - (data.length % 16)) % 16)])), cipher.final()]);
}
/** Protects a file of Word or Excel, as Office 2010 and later do. */
export function locked(bytes: Uint8Array, password: string): Buffer {
  const [salt, body, secret, input] = [16, 16, 32, 16].map((size) => randomBytes(size)), rounds = 1000;
  let base = sha(salt, Buffer.from(password, "utf16le"));
  for (let round = 0; round < rounds; round++) base = sha(word(round), base);
  const close = (purpose: string, data: Uint8Array) => encrypt(sha(base, Buffer.from(purpose, "hex")).subarray(0, 32), salt, data).toString("base64");
  const parts: Buffer[] = [];
  for (let at = 0; at < bytes.length; at += 4096) parts.push(encrypt(secret, sha(body, word(at / 4096)).subarray(0, 16), bytes.subarray(at, at + 4096)));
  const look = 'saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"';
  const xml = `<?xml version="1.0"?><encryption xmlns:p="p"><keyData ${look} saltValue="${body.toString("base64")}"/><keyEncryptors><keyEncryptor><p:encryptedKey spinCount="${rounds}" ${look} saltValue="${salt.toString("base64")}" encryptedVerifierHashInput="${close("fea7d2763b4b9e79", input)}" encryptedVerifierHashValue="${close("d7aa0f6d3061344e", sha(input))}" encryptedKeyValue="${close("146e0be7abacd0d6", secret)}"/></keyEncryptor></keyEncryptors></encryption>`;
  const file = lib.CFB.utils.cfb_new();
  lib.CFB.utils.cfb_add(file, "/EncryptionInfo", Buffer.concat([Buffer.from([4, 0, 4, 0, 0x40, 0, 0, 0]), Buffer.from(xml)]));
  lib.CFB.utils.cfb_add(file, "/EncryptedPackage", Buffer.concat([word(bytes.length), word(0), ...parts]));
  return Buffer.from(lib.CFB.write(file, { type: "buffer" }));
}

/** A list of people in one of the older formats of Excel: a title, headings and three rows, one of them hidden. */
export function people(type: "biff8" | "xlsb" | "xlsx"): Buffer {
  const sheet = lib.utils.aoa_to_sheet([["수료자 명단"], [], ["번호", "이름", "수료일", "점수"], [1, "김하나", 46387, 0.95], [2, "이두리", 46388, 0.8], [3, "박세찬", 46389, 0.7]]);
  for (const row of [4, 5, 6]) { (sheet[`C${row}`] as { z: string }).z = "yyyy-mm-dd"; (sheet[`D${row}`] as { z: string }).z = "0%"; }
  sheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }];
  const book = lib.utils.book_new();
  lib.utils.book_append_sheet(book, lib.utils.aoa_to_sheet([["안내"], ["다음 시트를 보세요"]]), "안내");
  lib.utils.book_append_sheet(book, sheet, "명단");
  return Buffer.from(lib.write(book, { type: "buffer", bookType: type }));
}
