'use strict';

// Shared by the page's Blob fallback and the streaming worker.
const giftRoot = new URL('.', typeof document === 'undefined'
  ? self.registration.scope : document.baseURI);
const giftCacheName = 'gift-cipher-v1:' + giftRoot.pathname;
const giftChunks = new Map();
const giftPending = new Map();
const giftMemoryLimit = 2 * 1024 * 1024;
let giftMemory = 0;
let giftDisk;

// Only the existing public ciphertext is mirrored. Neither keys nor URLs with fragments
// are passed to the second endpoint. Each piece is authenticated by openPacket.
const giftMirror = new URL('https://raw.githubusercontent.com/dmitrogrushdima/sasha/main/');
let mirrorUntil = 0;

async function downloadGift(url, expected, signal, progress) {
  const response = await fetch(url, {
    signal, mode: url.origin === self.location.origin ? 'same-origin' : 'cors',
    redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'
  });
  if (!response.ok) throw new Error('Unavailable: ' + response.status);
  progress();
  if (expected && response.body?.getReader) {
    const reader = response.body.getReader();
    const bytes = new Uint8Array(expected);
    let pos = 0;
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      if (value.length) progress();
      bytes.set(value,pos);
      pos += value.length;
    }
    if (pos !== expected) throw new Error('Incomplete packet');
    return bytes;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || (expected !== undefined && bytes.length !== expected)) {
    throw new Error('Incomplete packet');
  }
  return bytes;
}

async function fetchGiftBytes(file, expected) {
  const url = new URL(file, giftRoot);
  const relative = url.href.slice(giftRoot.href.length);
  if (url.origin !== giftRoot.origin || !url.href.startsWith(giftRoot.href) ||
      !/^(classic\.bin|data\/[a-f0-9]{16}-\d+\.bin)$/.test(relative)) {
    throw new Error('Unexpected resource');
  }
  const mirror = new URL(relative, giftMirror);
  if (relative === 'classic.bin') url.search = mirror.search = '?v=09ea80b3f404';
  for (let attempt = 0; attempt < 2; attempt++) {
    const preferMirror = Date.now() < mirrorUntil;
    const endpoints = preferMirror ? [mirror,url] : [url,mirror];
    const stop = new AbortController();
    let deadline, headStart, started = false;
    let startBackup;
    const wait = new Promise(resolve => { startBackup = () => { started = true; resolve(); }; });
    const saveData = self.navigator?.connection?.saveData;
    const progress = (receiving = true) => {
      clearTimeout(deadline);
      clearTimeout(headStart);
      deadline = setTimeout(() => stop.abort(), attempt ? 16000 : 10000);
      if (!started && !saveData && Promise.any && url.href !== mirror.href) {
        headStart = setTimeout(startBackup, receiving ? 3500 : 1800);
      }
    };
    progress(false);
    try {
      const get = async target => {
        const bytes = await downloadGift(target, expected, stop.signal, progress);
        if (!stop.signal.aborted && url.origin !== mirror.origin) {
          if (target === mirror) mirrorUntil = Date.now() + 60000;
          else if (preferMirror) mirrorUntil = 0;
        }
        return bytes;
      };
      if (url.href === mirror.href || !Promise.any || saveData) return await get(endpoints[attempt]);
      const primary = get(endpoints[0]).catch(error => { startBackup(); throw error; });
      const backup = wait.then(() => get(endpoints[1]));
      return await Promise.any([primary,backup]);
    } catch (error) {
      if (attempt || self.navigator?.onLine === false) throw error;
    } finally {
      clearTimeout(deadline);
      clearTimeout(headStart);
      stop.abort();
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
}


async function openPacket(key, bytes, label) {
  const clear = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.subarray(0, 12),
    additionalData: new TextEncoder().encode(label),
  }, key, bytes.subarray(12));
  return new Uint8Array(clear);
}

// Private browsing, storage pressure and slow cache backends must not block playback.
async function withGiftDisk(action) {
  if (giftDisk === null) return;
  let timer;
  try {
    giftDisk ??= self.caches.open(giftCacheName);
    return await Promise.race([
      giftDisk.then(action),
      new Promise((_, reject) => { timer = setTimeout(reject, 900); }),
    ]);
  } catch {
    giftDisk = null;
  } finally {
    clearTimeout(timer);
  }
}

function forgetPacket(url) {
  const packet = giftChunks.get(url);
  if (packet) {
    giftMemory -= packet.bytes.byteLength;
    giftChunks.delete(url);
  }
}

function getPacket(url, expected, bypassDisk = false) {
  const hit = giftChunks.get(url);
  if (hit && hit.bytes.byteLength === expected) {
    giftChunks.delete(url);
    giftChunks.set(url, hit);
    return Promise.resolve(hit);
  }
  if (giftPending.has(url)) return giftPending.get(url);
  const request = (async () => {
    let bytes;
    if (!bypassDisk) bytes = await withGiftDisk(async cache => {
      const response = await cache.match(url);
      if (!response) return;
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength === expected) return new Uint8Array(buffer);
    });
    const saved = !!bytes;
    if (!bytes) bytes = await fetchGiftBytes(url, expected);
    const packet = { bytes, saved };
    if (bytes.byteLength <= giftMemoryLimit) {
      forgetPacket(url);
      while (giftMemory + bytes.byteLength > giftMemoryLimit) {
        forgetPacket(giftChunks.keys().next().value);
      }
      giftMemory += bytes.byteLength;
      giftChunks.set(url, packet);
    }
    return packet;
  })().finally(() => giftPending.delete(url));
  giftPending.set(url, request);
  return request;
}

function partInfo(file, index) {
  const name = file.id + '-' + index;
  const url = new URL('data/' + name + '.bin', giftRoot).href;
  // The existing packet format adds 12 bytes of IV and 16 bytes of GCM tag.
  const expected = Math.min(file.chunk, file.size - index * file.chunk) + 28;
  return { name, url, expected };
}

function prefetchPart(file, index) {
  if (giftPending.size >= 3 || self.navigator?.connection?.saveData) return;
  const { url, expected } = partInfo(file, index);
  getPacket(url, expected).catch(() => {}); // A later foreground request can retry.
}

async function readPart(key, file, index) {
  const { name, url, expected } = partInfo(file, index);
  let packet = await getPacket(url, expected);
  let clear;
  try {
    clear = await openPacket(key, packet.bytes, name);
  } catch (error) {
    // An old disk entry may have the same size and URL after a redeploy.
    if (!packet.saved || error.name !== 'OperationError') throw error;
    if (giftChunks.get(url) === packet) forgetPacket(url);
    packet = await getPacket(url, expected, true);
    clear = await openPacket(key, packet.bytes, name);
  }
  if (!packet.saved) {
    packet.saved = true;
    // Only authenticated ciphertext goes to disk. Never persist the key or plaintext.
    void withGiftDisk(cache => cache.put(url, new Response(packet.bytes)));
  }
  return clear;
}
