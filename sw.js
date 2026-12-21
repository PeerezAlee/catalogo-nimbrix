/* Service Worker liviano de Nimbrix
 * Cachea únicamente la interfaz (HTML, CSS, JS, logo y manifest).
 * NUNCA cachea el CSV de Google Sheets ni enlaces de WhatsApp ni fotos externas.
 */
const SHELL_CACHE = "nimbrix-shell-v2";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./logo-nimbrix.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await Promise.allSettled(
        SHELL_ASSETS.map((asset) => cache.add(new Request(asset, { cache: "reload" })))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Ignorar siempre dominios externos (Google Sheets CSV, PostImg, WhatsApp, etc.)
  if (url.origin !== self.location.origin) return;

  // Ignorar fallback.json para evitar devolver un respaldo viejo si se actualizó en el repo
  if (url.pathname.endsWith("/fallback.json")) {
    event.respondWith(
      fetch(req, { cache: "no-cache" }).catch(() => caches.match(req))
    );
    return;
  }

  // Estrategia network-first para navegación y archivos del shell:
  // si hay internet trae lo último (validando ETag); si no hay red, abre al instante desde caché.
  const isDocOrCode =
    req.mode === "navigate" ||
    url.pathname.endsWith("/") ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".json");

  if (isDocOrCode) {
    event.respondWith(
      fetch(req, { cache: "no-cache" })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("./index.html") : undefined))
        )
    );
    return;
  }

  // Imágenes/iconos locales (logo-nimbrix.png): stale-while-revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
