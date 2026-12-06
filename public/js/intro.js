// Intro sebelum film: pilihan host, dan pemetaan posisi timeline room ke segmen (intro / film).
import { api } from './api.js';
import { el, formatTime, store } from './utils.js';

const PICK_KEY = 'nobar_intro_pick';
let options = []; // daftar intro dari server (khusus host)

/** Total detik semua intro di room ini. */
export const introTotal = studio => (studio.intros || []).reduce((sum, intro) => sum + intro.duration, 0);

/**
 * Timeline room dibuat satu garis: [intro 1][intro 2]...[film].
 * Mengembalikan segmen yang sedang berlaku pada `position` (detik di garis itu).
 */
export function segmentAt(studio, position) {
  const intros = studio.intros || [];
  let start = 0;
  for (let index = 0; index < intros.length; index++) {
    const intro = intros[index];
    if (position < start + intro.duration) {
      return { index, kind: 'intro', intro, url: intro.url, type: intro.type, start, length: intro.duration };
    }
    start += intro.duration;
  }
  return { index: intros.length, kind: 'movie', intro: null, url: studio.video_url, type: studio.video_type, start, length: 0 };
}

export async function loadIntroOptions() {
  try {
    ({ intros: options } = await api('intros'));
  } catch {
    options = [];
  }
  return options;
}

export const pickedIntros = container =>
  [...container.querySelectorAll('input:checked')].map(input => input.value);

/** Menggambar kotak centang intro. `selected` kosong = pakai pilihan terakhir host di perangkat ini. */
export function renderIntroPicks(container, selected) {
  const chosen = new Set(selected ?? store.get(PICK_KEY) ?? []);
  if (!options.length) {
    container.replaceChildren(el('span', { class: 'muted', text: 'Intro belum tersedia.' }));
    return;
  }
  container.replaceChildren(...options.map(option => {
    const input = el('input', { type: 'checkbox', value: option.key });
    input.checked = chosen.has(option.key) && option.configured;
    input.disabled = !option.configured;
    input.addEventListener('change', () => store.set(PICK_KEY, pickedIntros(container)));
    const note = option.configured ? '' : ' — link belum diisi (Dashboard > Intro)';
    return el('label', { class: 'check intro-pick' }, input,
      el('span', { text: `${option.name} · ${formatTime(option.duration)}${note}` }));
  }));
}
