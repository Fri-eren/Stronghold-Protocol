export function handleUIThemeRequest(event) {
  const request = event.request;
  if (request.method !== 'GET' || !['/assets/ui-share-20261112/', '/build/assets/ui-share-20261112/']
    .some(path => request.url.startsWith(new URL(path, self.location.origin || self.location.href).href))) return false;
  event.respondWith((async () => {
    const hit = await (await caches.open('stronghold-ui-themes-v1')).match(request.url);
    if (!hit?.headers.get('X-SP-UI-SHA256')) return fetch(request);
    const range = request.headers.get('Range');
    if (!range) return hit;
    // Audio seeks use a single byte range. Let the origin handle other formats.
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return fetch(request);
    const body = await hit.arrayBuffer(), length = body.byteLength;
    const start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), length - 1) : length - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= length) {
      return new Response(null, {status: 416, headers: {'Content-Range': `bytes */${length}`}});
    }
    const headers = new Headers(hit.headers);
    headers.set('Content-Range', `bytes ${start}-${end}/${length}`);
    headers.set('Content-Length', String(end - start + 1));
    headers.set('Accept-Ranges', 'bytes');
    return new Response(body.slice(start, end + 1), {status: 206, headers});
  })());
  return true;
}
