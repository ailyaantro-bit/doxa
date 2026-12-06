// Browser hanya mengenal endpoint /api/gas. URL Apps Script disimpan di server (.env).
import { store } from './utils.js';

const ENDPOINT = '/api/gas';
const SESSION_KEY = 'nobar_session';

let token = store.get(SESSION_KEY)?.token || '';
let onUnauthorized = () => {};

export const hasToken = () => Boolean(token);


export function setToken(value) {
  token = value || '';
  store.set(SESSION_KEY, token ? { token } : null);
}

export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

export async function api(action, payload = {}) {
  let data;
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, action, token }),
      signal: AbortSignal.timeout(30000)
    });
    data = await res.json();
  } catch {
    throw new ApiError('Koneksi ke server bermasalah.', 'NETWORK');
  }
  if (!data.ok) {
    if (data.code === 'UNAUTHORIZED') onUnauthorized(data.error);
    throw new ApiError(data.error || 'Permintaan gagal.', data.code);
  }
  return data;
}

/** Subtitle diambil lewat server (menghindari batasan CORS) dan hanya untuk user yang login. */
export async function fetchSubtitleText(url) {
  let res;
  try {
    res = await fetch(`/api/sub?u=${encodeURIComponent(url)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20000)
    });
  } catch {
    throw new ApiError('Koneksi ke server bermasalah.', 'NETWORK');
  }
  const text = await res.text();
  if (!res.ok) throw new ApiError(text.slice(0, 200) || 'Subtitle gagal dimuat.', 'SUBTITLE');
  return text;
}
