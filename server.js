'use strict';
// Server lokal / VPS tanpa dependency. Jalankan: node server.js  (Node 18+)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { forwardToGas, MAX_UPLOAD } = require('./lib/proxy');
const { serveSubtitle } = require('./lib/subtitle');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
  }
}
loadEnv(path.join(__dirname, '.env'));

// Hanya folder public/ yang bisa diakses; .env dan kode server tidak ikut tersaji
const PUBLIC_DIR = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon'
};

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function handleApi(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Gunakan POST.' });
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    return sendJson(res, 415, { ok: false, error: 'Content-Type harus application/json.' });
  }
  const chunks = [];
  let size = 0;
  req.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_UPLOAD) req.destroy(); // batas per-aksi diperiksa lagi di proxy
    else chunks.push(chunk);
  });
  req.on('end', async () => {
    let body = null;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* ditolak proxy */ }
    const { status, data } = await forwardToGas(body);
    sendJson(res, status, data);
  });
}

/** Mengambil berkas subtitle (.srt/.vtt) dari link host lalu meneruskannya sebagai teks. */
async function handleSubtitle(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Gunakan GET.' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const target = new URL(req.url, 'http://localhost').searchParams.get('u') || '';
  const { status, text } = await serveSubtitle(token, target);
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(text);
}

function handleStatic(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const file = path.join(PUBLIC_DIR, pathname);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404');
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(data);
  });
}

const port = Number(process.env.PORT) || 3000;
http.createServer((req, res) => {
  const route = req.url.split('?')[0];
  if (route === '/api/gas') handleApi(req, res);
  else if (route === '/api/sub') handleSubtitle(req, res);
  else handleStatic(req, res);
}).listen(port, () => {
  console.log(`NobarStudio berjalan di http://localhost:${port}`);
  if (!process.env.GAS_WEBAPP_URL) console.warn('PERINGATAN: GAS_WEBAPP_URL belum diisi di .env');
});
