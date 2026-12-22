/**
 * Production static host for Expo web export (`dist/`).
 * SPA fallback so Expo Router deep links keep working.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { securityHeaders } from './httpSecurity.mjs';
import { serviceMeta } from './buildMeta.mjs';
import { staticMissKind } from './staticFiles.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', 'dist');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3030);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res, code, body, type = 'text/plain; charset=utf-8') {
  const cache =
    code === 200 && (type.startsWith('text/html') || type.includes('javascript') || type.includes('css'))
      ? 'no-cache'
      : 'public, max-age=3600';
  res.writeHead(code, {
    'Content-Type': type,
    'Cache-Control': cache,
    ...securityHeaders(),
  });
  res.end(body);
}

function safeJoin(root, reqPath) {
  const decoded = decodeURIComponent((reqPath || '/').split('?')[0]);
  const cleaned = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const full = path.join(root, cleaned);
  if (!full.startsWith(root)) return null;
  return full;
}

const server = http.createServer((req, res) => {
  try {
  if (!fs.existsSync(ROOT)) {
    return send(res, 503, 'TradFlow web dist missing. Run: npm run export:web\n');
  }

  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/healthz' || urlPath === '/api/health') {
    return send(
      res,
      200,
      JSON.stringify({ ...serviceMeta('tradeflow-web'), supabase: 'see-api' }),
      'application/json',
    );
  }

  const method = req.method || 'GET';
  if (
    method !== 'GET' &&
    method !== 'HEAD' &&
    (urlPath.endsWith('/actions') || urlPath.endsWith('/actions/'))
  ) {
    return send(
      res,
      410,
      JSON.stringify({
        ok: false,
        error: 'artifact_actions_removed',
        hint: 'Use member Bearer APIs under /api/captain/* and /api/tfc/*',
      }),
      'application/json; charset=utf-8',
    );
  }

  let filePath = safeJoin(ROOT, urlPath === '/' ? '/index.html' : urlPath);
  if (!filePath) return send(res, 400, 'Bad path');

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    if (staticMissKind(urlPath) === 'asset-404') {
      return send(res, 404, 'Not found');
    }
    filePath = path.join(ROOT, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    return send(res, 404, 'Not found');
  }

  const ext = path.extname(filePath).toLowerCase();
  const type = TYPES[ext] || 'application/octet-stream';
  send(res, 200, fs.readFileSync(filePath), type);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', msg: 'web_unhandled', message: err instanceof Error ? err.message : 'error' }));
    if (!res.headersSent) send(res, 500, 'Unavailable');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`tradeflow-web listening on http://${HOST}:${PORT} → ${ROOT}`);
});
