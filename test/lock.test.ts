import { expect, it } from "vitest";
import { lock, unlock } from "../src/io/lock.ts";

it("locks a draft with the password of its document", async () => {
  const bytes = new TextEncoder().encode("비밀 ".repeat(50));
  const [one, two] = [await lock(bytes, "hanpen1"), await lock(bytes, "hanpen1")];
  expect(Buffer.from(one.bytes).includes("비밀")).toBe(false);
  expect(one.lock.iv).not.toEqual(two.lock.iv);
  expect(await unlock(one.bytes, one.lock, "hanpen1")).toEqual(bytes);
  expect(await unlock(one.bytes, one.lock, "hanpen2")).toBeNull();
  const other = await lock(bytes, "hanpen2");
  expect(other.lock.salt).not.toEqual(one.lock.salt);
  expect(await unlock(other.bytes, other.lock, "hanpen2")).toEqual(bytes);
});
