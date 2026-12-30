// Locks the drafts of documents that have a password. The engine can write files with a password too,
// but leaves the preview in them readable unless the document is copied first (see `write.ts`). This
// covers all of the draft, runs beside the page, and makes guessing the password slow.

/** The bytes are readable only with the password. */
export interface Lock { salt: Uint8Array; iv: Uint8Array }

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
async function keyOf(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const secret = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: 600_000 }, secret, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/** Making a key is slow on purpose, so it is kept for the next draft. */
let last: { password: string; salt: Uint8Array; key: Promise<CryptoKey> } | null = null;

export async function lock(bytes: Uint8Array, password: string): Promise<{ bytes: Uint8Array; lock: Lock }> {
  if (last?.password !== password) {
    const salt = random(16);
    last = { password, salt, key: keyOf(password, salt) };
  }
  const { salt, key } = last;
  const iv = random(12);
  return { bytes: new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key, bytes as BufferSource)), lock: { salt, iv } };
}

/** Returns null when the password is wrong. */
export async function unlock(bytes: Uint8Array, { salt, iv }: Lock, password: string): Promise<Uint8Array | null> {
  const key = await keyOf(password, salt);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, bytes as BufferSource));
  } catch { return null; }
}
