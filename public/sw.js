self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Pass-through fetch handler so Chrome enables standalone PWA Install
// without serving stale SQLite ERP responses.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
});
