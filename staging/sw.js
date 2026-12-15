const CACHE_PREFIX = new URL(self.registration.scope).pathname.endsWith("/staging/") ? "astip-szz-staging-" : "astip-szz-";
const CACHE_VERSION = `${CACHE_PREFIX}v557-staging-protocol-schedule`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const TILE_CACHE = "astip-szz-map-tiles-v1";
const OFFLINE_SYNC_TAG = "astip-szz-offline-sync";
const RUNTIME_CACHE_MAX_ENTRIES = 260;
const TILE_CACHE_MAX_ENTRIES = 1500;

const PRECACHE_URLS = ["./","./index.html","./late.js","./official-template.rtf","./official-stop-template.rtf","./official-service-template.rtf","./manifest.webmanifest","./szz-icon.svg","./szz-icon-192.png","./szz-icon-512.png","./szz-app-icon-192.png","./szz-app-icon-512.png","./szz-app-icon-maskable-192.png","./szz-app-icon-maskable-512.png","./szz-logo.png","./szz-logo-display.png","./podpis-tipek.png","./podpis-tipek.jpg","./vendor/leaflet/leaflet.css","./vendor/leaflet/leaflet.js","./vendor/leaflet/images/layers.png","./vendor/leaflet/images/layers-2x.png","./vendor/leaflet/images/marker-icon.png","./vendor/leaflet/images/marker-icon-2x.png","./vendor/leaflet/images/marker-shadow.png","./assets/manifest-DFy1VXtE.webmanifest","./assets/photo-upload-CHmC0Ang.js","./assets/szz-app-icon-192-NPugw1Cq.png","./assets/szz-logo-display-bhO5DHWi.png","./assets/zip-docx-CsnmNYND.js","./assets/point-panel-e70f3f8f57f6.css","./assets/index-no-mail-13e803797a47.css","./assets/protocol-required-48d2f1379701.css","./assets/detail-updates-465d88952ffe.css","./assets/route-panel-339fdb81d9f5.css","./assets/index-Dl0POJOE.js"];

const EXTERNAL_PRECACHE_URLS = [];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cacheUrls(cache, PRECACHE_URLS))
      .then(() => { cacheExternalShellUrls(); })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => isAppCacheForCurrentScope(key) && ![STATIC_CACHE, RUNTIME_CACHE, TILE_CACHE].includes(key))
          .map((key) => caches.delete(key))
      ))
      .then(() => trimCache(RUNTIME_CACHE, RUNTIME_CACHE_MAX_ENTRIES))
      .then(() => trimCache(TILE_CACHE, TILE_CACHE_MAX_ENTRIES))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (event.data && event.data.type === "SZZ_CACHE_APP_SHELL") {
    event.waitUntil(cacheClientShellUrls(event.data.urls, event.ports && event.ports[0]));
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag === OFFLINE_SYNC_TAG) {
    event.waitUntil(notifyClientsToSync("background-sync"));
  }
});

function isAppCacheForCurrentScope(key) {
  const staging = new URL(self.registration.scope).pathname.endsWith("/staging/");
  return key.startsWith(staging ? "astip-szz-staging-" : "astip-szz-")
    && (staging || !key.startsWith("astip-szz-staging-"));
}

async function notifyClientsToSync(reason) {
  const clientsList = await self.clients.matchAll({type: "window", includeUncontrolled: true});
  await Promise.all(clientsList.map((client) => client.postMessage({
    type: "SZZ_SYNC_REQUEST",
    reason
  })));
}

async function cacheUrls(cache, urls) {
  let index = 0;
  const worker = async () => {
    while (index < urls.length) {
      const url = urls[index++];
      try {
        const request = new Request(url, {cache: "reload"});
        let response = null;
        try {
          response = await fetch(request);
        } catch (error) {
          response = await fetch(new Request(url, {
            cache: "reload",
            mode: isSameOriginUrl(url) ? "same-origin" : "no-cors",
            credentials: isSameOriginUrl(url) ? "same-origin" : "omit"
          }));
        }
        if (response && (response.ok || response.type === "opaque")) {
          await cache.put(request, response.clone());
        }
      } catch (error) {
        console.warn("Offline cache: soubor se nepodařilo uložit", url, error);
      }
    }
  };
  await Promise.allSettled(Array.from({length: Math.min(4, urls.length)}, () => worker()));
}

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    const overflow = keys.length - maxEntries;
    if (overflow <= 0) return;
    await Promise.all(keys.slice(0, overflow).map((request) => cache.delete(request)));
  } catch (error) {
    console.warn("Offline cache: staré dočasné soubory se nepodařilo vyčistit", error);
  }
}

async function cacheExternalShellUrls() {
  try {
    const cache = await caches.open(STATIC_CACHE);
    await cacheUrls(cache, EXTERNAL_PRECACHE_URLS);
  } catch (error) {
    console.warn("Offline cache: externí knihovny se nepodařilo připravit", error);
  }
}

async function cacheClientShellUrls(urls, replyPort) {
  let count = 0;
  try {
    const safeUrls = normalizeClientShellUrls(urls);
    if (safeUrls.length) {
      const cache = await caches.open(STATIC_CACHE);
      await cacheUrls(cache, safeUrls);
      count = safeUrls.length;
    }
    if (replyPort) replyPort.postMessage({type: "SZZ_CACHE_APP_SHELL_DONE", count});
  } catch (error) {
    console.warn("Offline cache: shell aplikace se nepodařilo uložit", error);
    if (replyPort) replyPort.postMessage({type: "SZZ_CACHE_APP_SHELL_DONE", count, error: String(error && error.message || error)});
  }
}

function normalizeClientShellUrls(urls) {
  const unique = [];
  (Array.isArray(urls) ? urls : []).slice(0, 80).forEach((url) => {
    try {
      const parsed = new URL(url, self.registration.scope);
      const normalized = parsed.href;
      if (isClientShellUrl(parsed) && !unique.includes(normalized)) unique.push(normalized);
    } catch (error) {}
  });
  return unique;
}

function isClientShellUrl(url) {
  try {
    const scope = new URL(self.registration.scope);
    if (url.origin === self.location.origin && url.pathname.startsWith(scope.pathname)) {
      return url.pathname.includes("/assets/") ||
        /\/vendor\/leaflet\/(?:leaflet\.(?:css|js)|images\/(?:layers(?:-2x)?|marker-icon(?:-2x)?|marker-shadow)\.png)$/.test(url.pathname) ||
        /\/(?:offline-protocol-history-v\d+|mail-order-panel-fix-v\d+)\.js$/.test(url.pathname) ||
        /\/official-(?:(?:stop|service)-)?template\.rtf$/.test(url.pathname) ||
        /\/(index\.html|app\.css|late\.js|manifest\.webmanifest|sw\.js|szz-icon(?:-\d+)?\.png|szz-app-icon(?:-maskable)?-\d+\.png|szz-logo(?:-display)?\.png|podpis-tipek\.(?:png|jpg))$/.test(url.pathname) ||
        url.pathname === scope.pathname ||
        url.pathname === `${scope.pathname}index.html`;
    }
    return url.hostname === "unpkg.com" &&
      /^\/leaflet@1\.9\.4\/dist\/leaflet\.(?:css|js)$/.test(url.pathname);
  } catch (error) {
    return false;
  }
}

function isSameOriginUrl(url) {
  try {
    return new URL(url, self.location.href).origin === self.location.origin;
  } catch (error) {
    return false;
  }
}

async function networkFirst(request, options = {}) {
  const {fallbackToShell = false} = options;
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(new Request(request, {cache: "reload"}));
    if (response && response.ok) {
      cache.put(request, response.clone())
        .then(() => trimCache(RUNTIME_CACHE, RUNTIME_CACHE_MAX_ENTRIES))
        .catch(() => {});
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (!fallbackToShell) return Response.error();
    return (await caches.match("./")) ||
      (await caches.match("./index.html")) ||
      (await caches.match(new URL("./index.html", self.registration.scope).href)) ||
      Response.error();
  }
}

async function networkOnly(request) {
  try {
    return await fetch(request);
  } catch (error) {
    return Response.error();
  }
}

async function cacheFirst(request, cacheName = STATIC_CACHE) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === "opaque")) {
      await cache.put(request, response.clone());
      if (cacheName === TILE_CACHE) trimCache(TILE_CACHE, TILE_CACHE_MAX_ENTRIES);
    }
    return response;
  } catch (error) {
    return Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(isMapTileRequest(request) ? TILE_CACHE : RUNTIME_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && (response.ok || response.type === "opaque")) {
        cache.put(request, response.clone())
          .then(() => {
            if (!isMapTileRequest(request)) trimCache(RUNTIME_CACHE, RUNTIME_CACHE_MAX_ENTRIES);
          })
          .catch(() => {});
      }
      return response;
    })
    .catch(() => cached || Response.error());
  return cached || network;
}

function timeoutResponse(ms, response) {
  return new Promise((resolve) => setTimeout(() => resolve(response), ms));
}

async function appShellStaleWhileRevalidate(request, options = {}) {
  const {fallbackToShell = false, preferFreshNetwork = false, networkTimeoutMs = 700} = options;
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = (await cache.match(request)) || (fallbackToShell ? await shellFallbackResponse() : null);
  const network = fetch(new Request(request, {cache: "reload"}))
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone())
          .then(() => trimCache(RUNTIME_CACHE, RUNTIME_CACHE_MAX_ENTRIES))
          .catch(() => {});
      }
      return response;
    })
    .catch(() => cached || Response.error());
  if (preferFreshNetwork && cached) {
    return (await Promise.race([network, timeoutResponse(networkTimeoutMs, cached)])) || cached || Response.error();
  }
  return cached || network || Response.error();
}

async function shellFallbackResponse() {
  return (await caches.match("./")) ||
    (await caches.match("./index.html")) ||
    (await caches.match(new URL("./index.html", self.registration.scope).href)) ||
    null;
}

function isMapTileRequest(request) {
  try {
    const url = new URL(request.url);
    return url.hostname === "tile.openstreetmap.org" && /\/\d+\/\d+\/\d+\.png$/.test(url.pathname);
  } catch (error) {
    return false;
  }
}

function isFirebaseOrAuthRequest(request) {
  try {
    const url = new URL(request.url);
    const host = url.hostname;
    return host === "accounts.google.com" ||
      host === "apis.google.com" ||
      host === "oauth2.googleapis.com" ||
      host === "securetoken.googleapis.com" ||
      host === "identitytoolkit.googleapis.com" ||
      host === "firestore.googleapis.com" ||
      host === "firebase.googleapis.com" ||
      host === "firebaseinstallations.googleapis.com" ||
      host === "firebasestorage.googleapis.com" ||
      host.endsWith(".googleapis.com") && /\/(google\.firestore|identitytoolkit|securetoken)\//.test(url.pathname);
  } catch (error) {
    return false;
  }
}

function isRuntimeCacheAllowed(request) {
  try {
    const url = new URL(request.url);
    if (url.origin === self.location.origin) return true;
    if (isMapTileRequest(request)) return true;
    if (url.hostname === "unpkg.com" && ["script", "style"].includes(request.destination)) return true;
    if (url.hostname === "www.gstatic.com" && ["script", "style", "font"].includes(request.destination)) return true;
    if (url.hostname === "res.cloudinary.com" && request.destination === "image") return true;
    return request.destination === "image";
  } catch (error) {
    return false;
  }
}

function isStaticAssetRequest(request) {
  try {
    const url = new URL(request.url);
    if (url.origin === self.location.origin) {
      return request.destination !== "document" && (
        url.pathname.includes("/assets/") ||
        /\/vendor\/leaflet\/(?:leaflet\.(?:css|js)|images\/(?:layers(?:-2x)?|marker-icon(?:-2x)?|marker-shadow)\.png)$/.test(url.pathname) ||
        /\/(?:offline-protocol-history-v\d+|mail-order-panel-fix-v\d+)\.js$/.test(url.pathname) ||
        /\/official-(?:(?:stop|service)-)?template\.rtf$/.test(url.pathname) ||
        /\/(late\.js|manifest\.webmanifest|szz-icon(?:-\d+)?\.png|szz-app-icon(?:-maskable)?-\d+\.png|szz-logo(?:-display)?\.png|podpis-tipek\.(?:png|jpg))$/.test(url.pathname)
      );
    }
    return url.hostname === "unpkg.com" &&
      /^\/leaflet@1\.9\.4\/dist\/leaflet\.(?:css|js)$/.test(url.pathname);
  } catch (error) {
    return false;
  }
}

function isAppShellRequest(request) {
  try {
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return false;
    return request.destination === "document" ||
      request.destination === "script" ||
      request.destination === "style" ||
      request.destination === "manifest" ||
      /\/(index\.html|manifest\.webmanifest|sw\.js)$/.test(url.pathname);
  } catch (error) {
    return false;
  }
}

function isAppDownloadRequest(request) {
  try {
    const url = new URL(request.url);
    const root = new URL("./downloads/", self.registration.scope);
    return url.origin === root.origin && url.pathname.startsWith(root.pathname);
  } catch (error) {
    return false;
  }
}

self.addEventListener("fetch", (event) => {
  const {request} = event;
  if (request.method !== "GET") return;
  // Downloads must go directly to the network. A cached app shell is never an APK.
  if (isAppDownloadRequest(request)) return;
  if (isMapTileRequest(request)) {
    event.respondWith(cacheFirst(request, TILE_CACHE));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(appShellStaleWhileRevalidate(request, {
      fallbackToShell: true,
      preferFreshNetwork: true,
      networkTimeoutMs: 700
    }));
    return;
  }
  if (isStaticAssetRequest(request)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (isAppShellRequest(request)) {
    if (request.destination === "document") {
      event.respondWith(appShellStaleWhileRevalidate(request, {fallbackToShell: true}));
      return;
    }
    event.respondWith(networkFirst(request, {fallbackToShell: request.destination === "document"}));
    return;
  }
  if (isFirebaseOrAuthRequest(request) || !isRuntimeCacheAllowed(request)) {
    event.respondWith(networkOnly(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
