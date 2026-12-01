export default {
  async fetch(request, env) {
    const range = request.headers.get('Range')?.match(/^bytes=(\d*)-(\d*)$/i);
    if (request.method !== 'GET' || !range || (!range[1] && !range[2])) {
      return env.ASSETS.fetch(request);
    }

    const asset = await env.ASSETS.fetch(new Request(request.url));
    const validator = request.headers.get('If-Range');
    if (!asset.ok || (validator && validator !== asset.headers.get('ETag'))) {
      return asset;
    }

    // Safari uses byte ranges to load and seek within the short MP4.
    const bytes = await asset.arrayBuffer();
    const size = bytes.byteLength;
    const [, first, last] = range;
    const start = first ? Number(first) : Math.max(0, size - Number(last));
    const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
    const headers = new Headers(asset.headers);
    headers.set('Accept-Ranges', 'bytes');

    if (start > end) {
      headers.set('Content-Range', `bytes */${size}`);
      headers.set('Content-Length', '0');
      return new Response(null, { status: 416, headers });
    }

    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(bytes.slice(start, end + 1), { status: 206, headers });
  },
};
