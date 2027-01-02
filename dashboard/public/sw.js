// Lets the page open without signal. It always tries the network first, so a deploy shows up right away.
const CACHE = "dashboard";
const FILES = [
  "/",
  "/styles.css",
  "/theme.js",
  "/app.js",
  "/home.js",
  "/workout.js",
  "/store.js",
  "/plan.js",
  "/ui.js",
  "/favicon.svg",
];
const PATIENCE = 4000; // with one bar of signal, use the saved copy rather than wait

addEventListener("install", (event) => {
  skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});
addEventListener("activate", (event) => event.waitUntil(clients.claim()));

addEventListener("fetch", (event) => {
  const { origin, pathname } = new URL(event.request.url);
  if (event.request.method === "GET" && origin === location.origin && FILES.includes(pathname)) {
    event.respondWith(load(event, pathname));
  }
});

async function load(event, path) {
  const cache = await caches.open(CACHE);
  const network = fetch(event.request).then((response) => {
    // Sign-in redirects pass through and are never saved.
    if (response.ok && !response.redirected) event.waitUntil(cache.put(path, response.clone()));
    return response;
  });
  const saved = await cache.match(path);
  if (!saved) return network;
  const tooSlow = new Promise((resolve) => setTimeout(resolve, PATIENCE, saved));
  return Promise.race([network.catch(() => saved), tooSlow]);
}
