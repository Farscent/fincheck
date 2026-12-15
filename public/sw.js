// Only cache public shell assets. Never intercept API or private responses.
const CACHE = "fincheck-shell-v9";
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const response = await fetch("/", { cache: "reload" });
      if (!response.ok) throw new Error("Shell unavailable");
      const html = await response.clone().text();
      await cache.put("/", response);
      const assets = [...html.matchAll(/(?:src|href)="([^"?#]+)"/g)]
        .map((m) => m[1])
        .filter((p) => p.startsWith("/assets/"));
      await cache.addAll([
        ...new Set([
          ...assets,
          "/manifest.webmanifest",
          "/manifest-en.webmanifest",
          "/icon.svg",
          "/icon-192.png",
          "/icon-512.png",
          "/icon-maskable.png",
        ]),
      ]);
      for (const asset of assets.filter((p) => p.endsWith(".css"))) {
        const css = await (await cache.match(asset)).text();
        const fonts = [
          ...css.matchAll(/url\(["']?(\/assets\/[^)"']+)["']?\)/g),
        ].map((m) => m[1]);
        await cache.addAll([...new Set(fonts)]);
      }
      self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (
          (key.startsWith("ruang-shell-") ||
            key.startsWith("fincheck-shell-")) &&
          key !== CACHE
        )
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/")
  )
    return;
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(
        async () => (await caches.match("/")) || Response.error(),
      ),
    );
    return;
  }
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icon-") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/manifest-en.webmanifest"
  ) {
    event.respondWith(
      caches.match(event.request).then((hit) => hit || fetch(event.request)),
    );
  }
});
