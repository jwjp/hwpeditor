// The build fills in the files and the version.
const VERSION = "__VERSION__";
const FILES = __FILES__;
const SHELL = `hanpen-${VERSION}`;
const FONTS = "hanpen-fonts-1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("hanpen-") && name !== SHELL && name !== FONTS && name !== "hanpen-engine") await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // The page keeps the engine by itself.
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.endsWith(".wasm")) return;
  if (request.mode === "navigate") {
    // The newest page when online; it names its files by content, so old and new never mix.
    event.respondWith(fetch(request).catch(async () => (await caches.match(url.pathname, { cacheName: SHELL, ignoreVary: true })) ?? caches.match(new URL("./", location).pathname, { ignoreVary: true })));
  } else if (url.pathname.includes("/assets/") || url.pathname.includes("/fonts/") || url.pathname.includes("/spell/")) {
    event.respondWith((async () => {
      const kept = await caches.match(request, { ignoreVary: true });
      if (kept) return kept;
      const answer = await fetch(request);
      if (answer.ok && !url.pathname.includes("/assets/")) (await caches.open(FONTS)).put(request, answer.clone());
      return answer;
    })());
  } else event.respondWith(fetch(request).catch(async () => (await caches.match(request, { ignoreVary: true })) ?? Response.error()));
});
