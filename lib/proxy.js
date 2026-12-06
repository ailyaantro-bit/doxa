'use strict';
// Meneruskan request browser ke Google Apps Script.
// URL & secret hanya dibaca di server, tidak pernah dikirim ke browser.

const MAX_BODY = 20 * 1024;
// Hanya unggah stiker (gambar base64, maks 300 KB) yang boleh lebih besar
const MAX_UPLOAD = 600 * 1024;
const UPLOAD_ACTIONS = new Set(['sticker_save']);
const limitFor = action => (UPLOAD_ACTIONS.has(action) ? MAX_UPLOAD : MAX_BODY);
const TIMEOUT_MS = 25000;

function describeHtml(text) {
  return text
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, '[url]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

async function forwardToGas(payload) {
  const url = process.env.GAS_WEBAPP_URL;
  if (!url) {
    return { status: 500, data: { ok: false, error: 'GAS_WEBAPP_URL belum diatur di environment server.' } };
  }
  if (!payload || typeof payload !== 'object' || typeof payload.action !== 'string') {
    return { status: 400, data: { ok: false, error: 'Request tidak valid.' } };
  }

  if (Buffer.byteLength(JSON.stringify(payload)) > limitFor(payload.action)) {
    return { status: 413, data: { ok: false, error: 'Request terlalu besar.' } };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      // proxy_secret selalu ditimpa nilai dari server
      body: JSON.stringify({ ...payload, proxy_secret: process.env.PROXY_SECRET || '' }),
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const text = await res.text();
    try {
      return { status: 200, data: JSON.parse(text) };
    } catch {
      // Apps Script membalas halaman HTML: catat petunjuknya (tanpa URL, token, atau password)
      const hint = describeHtml(text);
      console.error('[proxy]', payload.action, 'balasan bukan JSON | HTTP', res.status, '|', hint);
      return {
        status: 502,
        data: { ok: false, error: `Apps Script tidak membalas JSON (HTTP ${res.status}). Cek URL dan akses deployment.` }
      };
    }
  } catch (err) {
    console.error('[proxy]', payload.action, err.name);
    return { status: 502, data: { ok: false, error: 'Server data tidak merespons. Coba lagi.' } };
  }
}

module.exports = { forwardToGas, MAX_BODY, MAX_UPLOAD };