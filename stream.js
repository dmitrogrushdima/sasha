'use strict';

const scope = self.registration.scope;
importScripts(new URL('read.js?v=09ea80b3f404', scope).href);
// Cache only the locked, public HTML and public drawings. Never cache
// a /protected/ response. Media packets have a separate ciphertext cache.
const shellPrefix = 'card-shell:' + giftRoot.pathname + ':';
const shellName = shellPrefix + '09ea80b3f404';
const rootURL = giftRoot.href;

async function remember(url, response) {
  if (response.status !== 200 || response.redirected) return;
  try {
    const copy = response.clone();
    const cache = await caches.open(shellName);
    await cache.put(url, copy);
  } catch {} // Private sessions and full disks must still work.
}
async function cached(url) {
  try { return await (await caches.open(shellName)).match(url); }
  catch { return undefined; }
}

// A successful HTTP status says nothing about a stalled or incomplete body.
// Only a complete locked page or a complete public drawing can replace the cache.
async function loadPublic(url, isPage, cacheMode = 'default', ms = 8000) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    const response = await fetch(url, {credentials:'omit', redirect:'error', signal:stop.signal,
      referrerPolicy:'no-referrer', cache:cacheMode});
    const type = response.headers.get('Content-Type') || '';
    if (response.status !== 200 || !(isPage ? /^text\/html\b/i : /^image\/(svg\+xml|webp|avif)\b/i).test(type)) {
      throw new Error('Unexpected response');
    }
    const bytes = await response.arrayBuffer();
    if (!bytes.byteLength) throw new Error('Empty resource');
    if (isPage) {
      const html = new TextDecoder().decode(bytes);
      if (!html.includes('id="sealed"') || !html.includes('id="entry"') || !html.includes('</html>')) {
        throw new Error('No complete card');
      }
    }
    const headers = new Headers(response.headers);
    headers.delete('Content-Encoding');
    headers.set('Content-Length', String(bytes.byteLength));
    return new Response(bytes, {headers});
  } finally { clearTimeout(timer); }
}

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(
    names.filter(n => n.startsWith(shellPrefix) && n !== shellName).map(n => caches.delete(n))
  )).catch(() => {}));
});

// Warm the cache from the browser's HTTP cache once on the first visit.
// These names are public paths only, never a full client URL.
self.addEventListener('message', event => {
  if (event.data?.type !== 'remember-card') return;
  const assets = ['assets/art/mitten.svg', 'assets/art/mei-mei' + (event.data.tall ? '-paw' : '') + '.webp',
                  'assets/music/covers/hochetsya-verit.webp'];
  event.waitUntil(Promise.all([rootURL, ...assets.map(path=>new URL(path,rootURL).href)].map(async url => {
    if (await cached(url)) return;
    const r = await loadPublic(url, url === rootURL, 'force-cache');
    await remember(url, r);
  })).catch(() => {}));
});

function openCard(event) {
  // Prefer a fresh response but do not leave the user waiting on a slow host.
  const online = loadPublic(rootURL, true, 'no-cache');
  event.waitUntil(online.then(response => remember(rootURL,response)).catch(()=>{}));
  return Promise.race([
    online.catch(() => cached(rootURL)),
    cached(rootURL).then(async saved => {
      if (!saved) return online;
      await new Promise(resolve => setTimeout(resolve, 400));
      return saved;
    })
  ]).then(r => r || failure(503)).catch(()=>failure(503));
}

function drawing(event, path) {
  const url = new URL(path,rootURL).href;
  const task = (async () => {
    const hit = await cached(url);
    if (hit) return {response:hit};
    try {
      const response = await loadPublic(url, false, 'default', path.includes('tsaritsa-loop') ? 18000 : 5000);
      return {response,save:remember(url,response)};
    } catch {
      const mirrorPath = path === 'assets/pins/tsaritsa-loop.avif' ? 'assets/pins/tsaritsa-loop.webp' : path;
      const response = await loadPublic(new URL(mirrorPath,giftMirror), false, 'default', 20000);
      return {response,save:remember(url,response)};
    }
  })();
  event.waitUntil(task.then(x=>x.save).catch(()=>{}));
  return task.then(x=>x.response).catch(()=>failure(503));
}



self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

function failure(status) {
  return new Response(null, { status, headers: privateHeaders });
}

// Each request has its own reply port. Never ask another tab for an absent key.
async function askClient(clientId, id) {
  const client = clientId && await self.clients.get(clientId);
  if (!client || !client.url.startsWith(scope)) return null;
  const { port1, port2 } = new MessageChannel();
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Client timed out')), 6000);
      port1.onmessage = event => resolve(event.data);
      port1.onmessageerror = reject;
      client.postMessage({ type: 'gift-key', id }, [port2]);
    });
  } finally {
    clearTimeout(timer);
    port1.close();
  }
}

// HTTP byte ranges are inclusive, including the two-byte probe used by Safari.
function byteRange(header, size) {
  if (header === null) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || !(match[1] || match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end ? [start, end] : null;
}

function streamRange(key, file, start, end, signal) {
  let offset = start;
  return new ReadableStream({
    async pull(controller) {
      try {
        if (signal.aborted) throw signal.reason;
        const index = Math.floor(offset / file.chunk);
        const base = index * file.chunk;
        const current = readPart(key, file, index);
        // Video consumes more bytes per second. Cap lookahead and respect data saver.
        if (base + file.chunk <= end && /^(video|audio)\//.test(file.type)) {
          prefetchPart(file, index + 1);
          if (file.type.startsWith('video/') && !(self.navigator.connection?.downlink < 3) && base + 2 * file.chunk <= end) {
            prefetchPart(file, index + 2);
          }
        }
        const bytes = await current;
        if (!key) return; // Canceled while decrypting.
        if (signal.aborted) throw signal.reason;
        if (bytes.byteLength !== Math.min(file.chunk, file.size - base)) {
          throw new Error('Incomplete file part');
        }
        const next = Math.min(base + bytes.byteLength, end + 1);
        controller.enqueue(bytes.subarray(offset - base, next - base));
        offset = next;
        if (offset > end) {
          key = null;
          controller.close();
        }
      } catch (error) {
        key = null;
        controller.error(error);
      }
    },
    cancel() { key = null; },
  }, { highWaterMark: 0 });
}

async function respond(event, id) {
  let reply;
  try {
    reply = await askClient(event.clientId, id);
  } catch {
    return failure(504);
  }
  if (!reply?.key || reply.file?.id !== id) return failure(403);
  const { file, key } = reply;
  if (!Number.isSafeInteger(file.size) || file.size < 1 ||
      !Number.isSafeInteger(file.chunk) || file.chunk < 1 ||
      !/^(image|audio|video)\/[a-z0-9.+-]+$/i.test(file.type)) return failure(500);

  const { request } = event;
  const range = request.headers.get('Range');
  const bounds = byteRange(range, file.size);
  const headers = { ...privateHeaders, 'Accept-Ranges': 'bytes' };
  if (!bounds) {
    headers['Content-Range'] = 'bytes */' + file.size;
    return new Response(null, { status: 416, headers });
  }
  const [start, end] = bounds;
  headers['Content-Type'] = file.type;
  headers['Content-Length'] = String(end - start + 1);
  if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + file.size;
  const body = request.method === 'HEAD' ? null : streamRange(key, file, start, end, request.signal);
  return new Response(body, { status: range ? 206 : 200, headers });
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(scope)) return;
  const relativePath = url.pathname.slice(new URL(scope).pathname.length);
  if (request.method === 'GET' && request.mode === 'navigate' && /^(?:index\.html)?$/.test(relativePath)) {
    event.respondWith(openCard(event));
    return;
  }
  if (request.method === 'GET' && request.destination === 'image' && !url.search &&
      /^assets\/[a-z0-9_/-]+\.(?:webp|svg|avif)$/i.test(relativePath)) {
    event.respondWith(drawing(event, relativePath));
    return;
  }
  const match = /^protected\/([a-f0-9]{16})\.(?:mp4|mp3|m4a|png|jpg|webp)$/i.exec(relativePath);
  if (match) event.respondWith(respond(event, match[1]));
});
