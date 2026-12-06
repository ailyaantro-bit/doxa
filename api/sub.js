'use strict';
// Serverless function untuk Vercel (endpoint: /api/sub?u=<link subtitle>)
const { serveSubtitle } = require('../lib/subtitle');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Gunakan GET.' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const { status, text } = await serveSubtitle(token, String(req.query.u || ''));
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(status).send(text);
};
