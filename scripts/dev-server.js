// Local dev: static files + /api/cfp with an in-memory store.  Usage: node scripts/dev-server.js [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import cfp from '../api/cfp.js';
import bowls from '../api/bowls.js';
const root = path.resolve(process.cwd());
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/cfp') return cfp(req, res);
  if (u.pathname === '/api/bowls') return bowls(req, res);
  let p = path.join(root, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', types[path.extname(p)] || 'application/octet-stream');
  fs.createReadStream(p).pipe(res);
}).listen(Number(process.argv[2]) || 8765, () => console.log('dev server up'));
