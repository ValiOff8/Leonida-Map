// The build prepends the exact list of files and its content hash.
declare const version: string;
declare const assets: string[];

const worker = self as unknown as ServiceWorkerGlobalScope;
const scope = worker.registration.scope;
const cachePrefix = 'leonida-map:' + scope + ':';
const previousCachePrefix = 'leonida-atlas:' + scope + ':';
const cacheKey = cachePrefix + version;
const entry = new URL('index.html', worker.registration.scope);
const files = new Set(assets.map(path => new URL(path, worker.registration.scope).href));

worker.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheKey).then(cache => cache.addAll(
    [...files].map(url => new Request(url, { cache: 'reload' }))
  )));
});

worker.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key =>
      key.startsWith(previousCachePrefix) || (key.startsWith(cachePrefix) && key !== cacheKey))
      .map(key => caches.delete(key)));
    await worker.clients.claim();
  })());
});

worker.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  let resource = url.href;
  if (event.request.mode === 'navigate' &&
      url.origin + url.pathname === worker.registration.scope) resource = entry.href;
  if (event.request.mode === 'navigate' && url.origin + url.pathname === entry.href) resource = entry.href;
  if (!files.has(resource)) return;
  event.respondWith(caches.open(cacheKey).then(async cache => await cache.match(resource) ?? fetch(event.request)));
});
