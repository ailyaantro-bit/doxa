// Subtitle .srt / .vtt yang digambar sendiri di atas pemutar (berlaku untuk file video maupun YouTube).
import { fetchSubtitleText } from './api.js';
import { el } from './utils.js';

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

const seconds = m => Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;

/** Mengurai SRT dan WebVTT menjadi daftar { start, end, text }. Tag HTML dibuang (teks tampil sebagai teks biasa). */
export function parseSubtitles(raw) {
  const cues = [];
  for (const block of String(raw).replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex(line => line.includes('-->'));
    if (at === -1) continue;
    const [from, to] = lines[at].split('-->');
    const start = from.match(TIME);
    const end = to.match(TIME);
    if (!start || !end) continue;
    const text = lines.slice(at + 1).join('\n')
      .replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      .trim();
    if (text) cues.push({ start: seconds(start), end: seconds(end), text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** Cue yang aktif pada waktu t (bisa lebih dari satu bila tumpang tindih). */
export function activeCues(cues, t) {
  let lo = 0;
  let hi = cues.length - 1;
  let last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t) { last = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const found = [];
  for (let i = last; i >= 0 && i > last - 6; i--) if (cues[i].end > t) found.unshift(cues[i]);
  return found;
}

export function createSubtitles(box) {
  let cues = [];
  let enabled = true;
  let shown = null;
  let loadId = 0;

  function render(list) {
    const key = list.map(c => c.text).join('\u0000');
    if (key === shown) return;
    shown = key;
    box.replaceChildren(...list.flatMap(c => c.text.split('\n').map(line => el('div', {}, el('span', { text: line })))));
    box.hidden = !list.length;
  }

  function accept(text) {
    const parsed = parseSubtitles(text);
    if (!parsed.length) throw new Error('Isi subtitle kosong atau formatnya tidak dikenali. Gunakan .srt atau .vtt.');
    cues = parsed;
    return cues.length;
  }

  return {
    count: () => cues.length,
    clear() { loadId++; cues = []; render([]); },
    async loadUrl(url) {
      const id = ++loadId;
      const text = await fetchSubtitleText(url);
      if (id !== loadId) return cues.length; // diganti oleh pemuatan yang lebih baru
      return accept(text);
    },
    loadText(text) { loadId++; return accept(text); },
    setEnabled(value) { enabled = value; if (!value) render([]); },
    setSize(size) { box.dataset.size = size; },
    /** time < 0 berarti tidak sedang menayangkan film (mis. saat intro). */
    update(time) { render(enabled && time >= 0 && cues.length ? activeCues(cues, time) : []); }
  };
}
