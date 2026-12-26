// Minimal HTTP server for the React e-commerce verification fixture.
// Binds strictly to loopback 127.0.0.1:3000 inside the shared network namespace.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const HOST = '127.0.0.1';
const PORT = 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function send(res, status, body, type) {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'X-Upstream-App': 'rikkei-ss11-bai01-frontend',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  console.log(
    `[upstream] ${req.method} ${req.url} ` +
      `Host=${req.headers.host || '-'} ` +
      `X-Real-IP=${req.headers['x-real-ip'] || '-'} ` +
      `X-Forwarded-For=${req.headers['x-forwarded-for'] || '-'} ` +
      `X-Forwarded-Proto=${req.headers['x-forwarded-proto'] || '-'}`
  );

  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  if (urlPath === '/health') {
    send(
      res,
      200,
      JSON.stringify({ status: 'ok', app: 'rikkei-ss11-bai01-frontend', port: PORT, path: req.url }),
      'application/json; charset=utf-8'
    );
    return;
  }

  // Serve built static files safely; fall back to index.html for React routes.
  const candidate = path.normalize(path.join(DIST, urlPath));
  const filePath = candidate.startsWith(DIST)
    ? (fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : path.join(DIST, 'index.html'))
    : path.join(DIST, 'index.html');

  if (!fs.existsSync(filePath)) {
    send(res, 500, 'Frontend build missing (dist/index.html not found)\n', 'text/plain; charset=utf-8');
    return;
  }

  const body = fs.readFileSync(filePath);
  send(res, 200, body, MIME[path.extname(filePath)] || 'application/octet-stream');
});

server.listen(PORT, HOST, () => {
  console.log(`[upstream] Rikkei E-Commerce verification fixture listening on http://${HOST}:${PORT}`);
});
