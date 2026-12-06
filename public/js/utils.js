export const $ = id => document.getElementById(id);

/** Pembuat elemen aman: teks selalu lewat textContent, bukan innerHTML. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null) node.setAttribute(key, value);
  }
  node.append(...children.filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function toast(message, type = '') {
  const node = el('div', { class: `toast ${type}`, text: message });
  document.getElementById('toasts').append(node);
  setTimeout(() => node.remove(), 3500);
}

export async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMessage);
  } catch {
    window.prompt('Salin teks ini:', text);
  }
}

export function showError(node, message = '') {
  node.textContent = message;
  node.hidden = !message;
}

/** Menonaktifkan tombol submit selama proses supaya tidak terkirim dua kali. */
export async function withBusy(button, label, task) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    return await task();
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

/** localStorage bisa melempar error (mode privat), jadi selalu dibungkus. */
export const store = {
  get(key, area = 'localStorage') {
    try { return JSON.parse(window[area].getItem(key)); } catch { return null; }
  },
  set(key, value, area = 'localStorage') {
    try {
      if (value === null) window[area].removeItem(key);
      else window[area].setItem(key, JSON.stringify(value));
    } catch { /* abaikan */ }
  }
};

/** Mengubah parameter URL tanpa memuat ulang halaman (nilai kosong = hapus parameter). */
export function setParams(changes, push = false) {
  const params = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const query = params.toString();
  const url = location.pathname + (query ? `?${query}` : '');
  if (url !== location.pathname + location.search) history[push ? 'pushState' : 'replaceState'](null, '', url);
}

/** "75", "1:15", atau "1:02:03" menjadi detik; NaN bila formatnya salah. */
export function parseClock(text) {
  const value = String(text ?? '').trim();
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  const m = value.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
}
