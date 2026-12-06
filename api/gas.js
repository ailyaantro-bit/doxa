'use strict';
// Serverless function untuk Vercel (endpoint: /api/gas)
const { forwardToGas, MAX_UPLOAD } = require('../lib/proxy');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Gunakan POST.' });
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    return res.status(415).json({ ok: false, error: 'Content-Type harus application/json.' });
  }

  let body = req.body;
  try {
    if (typeof body === 'string') body = JSON.parse(body);
  } catch {
    body = null;
  }
  if (JSON.stringify(body || '').length > MAX_UPLOAD) { // batas per-aksi diperiksa lagi di proxy
    return res.status(413).json({ ok: false, error: 'Request terlalu besar.' });
  }

  const { status, data } = await forwardToGas(body);
  res.status(status).json(data);
};
