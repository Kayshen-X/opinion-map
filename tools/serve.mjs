import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../docs/', import.meta.url)),
  port = Number(process.env.PORT || 47832);
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
};
createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!['GET', 'HEAD'].includes(req.method)) throw Error();
    if (p === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"app":"static"}');
    }
    const name = resolve(root, '.' + (p.endsWith('/') ? p + 'index.html' : p));
    if (!name.startsWith(root) || name.includes(sep + '.')) throw Error();
    const data = await readFile(name);
    res.writeHead(200, {
      'content-type': types[extname(name)] || 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? null : data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
