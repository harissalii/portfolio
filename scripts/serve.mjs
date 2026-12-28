// Local preview that behaves like the host: security headers, 404 page and the two API routes.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { handleContact } from '../lib/contact.mjs';
import { handleCollect } from '../lib/collect.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff': 'font/woff', '.pdf': 'application/pdf', '.xml': 'application/xml', '.txt': 'text/plain' };

export async function serve(dir, port = 0, env = process.env) {
  const headers = {};
  const block = (await readFile(path.join(dir, '_headers'), 'utf8')).split(/\n(?=\/)/)[0];
  for (const line of block.split('\n').slice(1)) { const i = line.indexOf(':'); if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      const chunks = []; for await (const c of req) chunks.push(c);
      const request = new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
      const response = url.pathname === '/api/contact' ? await handleContact(request, env) : await handleCollect(request, null);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      return res.end(await response.text());
    }
    let file = path.join(dir, path.normalize(decodeURIComponent(url.pathname)));
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    let body, status = 200;
    try { if (!file.startsWith(dir) || path.basename(file) === '_headers') throw new Error(); body = await readFile(file); }
    catch { status = 404; file = path.join(dir, '404.html'); body = await readFile(file); }
    res.writeHead(status, { ...headers, 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  });
  await new Promise((r) => server.listen(port, r));
  return server;
}

if (process.argv[1] === import.meta.filename) {
  await serve(path.join(import.meta.dirname, '..', 'dist'), 4173);
  console.log('Preview at http://localhost:4173');
}
