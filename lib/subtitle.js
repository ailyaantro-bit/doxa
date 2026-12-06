'use strict';
// Mengambil berkas subtitle dari link yang diisi host, lalu mengembalikannya sebagai teks.
// Lewat server karena banyak situs subtitle tidak mengizinkan CORS dari browser.
// Dijaga terhadap SSRF: hanya http/https port bawaan, alamat privat/loopback ditolak
// (diperiksa pada IP hasil DNS yang benar-benar dipakai untuk koneksi), ukuran maks 1 MB.

const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');
const { forwardToGas } = require('./proxy');

const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 3;

class SafeError extends Error {} // pesan aman ditampilkan ke pengguna

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('::ffff:')) {
      const tail = v.slice(7);
      return net.isIPv4(tail) ? isPrivateIp(tail) : true;
    }
    return /^(fc|fd|fe[89ab])/.test(v);
  }
  return true;
}

function safeLookup(hostname, options, callback) {
  const opts = typeof options === 'function' ? {} : options || {};
  const done = typeof options === 'function' ? options : callback;
  dns.lookup(hostname, { all: true, family: opts.family || 0 }, (err, addresses) => {
    if (err) return done(err);
    if (!addresses.length || addresses.some(a => isPrivateIp(a.address))) {
      return done(new SafeError('Alamat link tidak diizinkan.'));
    }
    if (opts.all) return done(null, addresses);
    return done(null, addresses[0].address, addresses[0].family);
  });
}

function fetchBuffer(urlText, redirects = 0) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(urlText); } catch { return reject(new SafeError('Link subtitle tidak valid.')); }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) {
      return reject(new SafeError('Link subtitle harus http:// atau https://'));
    }
    if (url.port && url.port !== '80' && url.port !== '443') {
      return reject(new SafeError('Port link subtitle tidak diizinkan.'));
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // IP langsung tidak melewati DNS lookup, jadi diperiksa di sini
    if (net.isIP(host) && isPrivateIp(host)) return reject(new SafeError('Alamat link tidak diizinkan.'));

    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, {
      method: 'GET',
      lookup: safeLookup,
      timeout: TIMEOUT_MS,
      headers: { 'User-Agent': 'NobarStudio-Subtitle/1.0', Accept: 'text/plain,*/*;q=0.5', 'Accept-Encoding': 'identity' }
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects >= MAX_REDIRECTS) return reject(new SafeError('Link subtitle dialihkan terlalu banyak.'));
        let next;
        try { next = new URL(res.headers.location, url).href; } catch { return reject(new SafeError('Pengalihan link tidak valid.')); }
        return resolve(fetchBuffer(next, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new SafeError(`Server subtitle membalas HTTP ${res.statusCode}.`));
      }
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BYTES) req.destroy(new SafeError('Berkas subtitle terlalu besar (maks 1 MB).'));
        else chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new SafeError('Server subtitle terlalu lama merespons.')));
    req.on('error', reject);
    req.end();
  });
}

/** Subtitle Indonesia lama sering memakai Windows-1252, bukan UTF-8. */
function decode(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

async function serveSubtitle(token, target) {
  if (!token) return { status: 401, text: 'Belum masuk.' };
  const auth = await forwardToGas({ action: 'me', token });
  if (auth.status !== 200 || !auth.data.ok) return { status: 401, text: 'Sesi login tidak valid.' };

  try {
    const text = decode(await fetchBuffer(String(target).slice(0, 600)));
    if (/^\s*<(!doctype|html)/i.test(text)) {
      return { status: 415, text: 'Link mengarah ke halaman web, bukan berkas subtitle .srt/.vtt.' };
    }
    return { status: 200, text };
  } catch (err) {
    if (!(err instanceof SafeError)) console.error('[subtitle]', err.code || err.name);
    return { status: 502, text: err instanceof SafeError ? err.message : 'Subtitle tidak dapat diambil dari link itu.' };
  }
}

module.exports = { serveSubtitle, isPrivateIp, fetchBuffer, decode };
