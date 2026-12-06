// Dashboard host: kelola room & peserta, katalog film, stiker, dan link intro.
// Semua teks dari server dirender lewat el() (textContent), tidak pernah lewat innerHTML.
import { api } from './api.js';
import { join, openCreate, refreshCatalog } from './catalog.js';
import { stickerSource } from './chat.js';
import { $, copyText, el, formatTime, parseClock, showError, toast, withBusy } from './utils.js';

const TABS = ['rooms', 'movies', 'stickers', 'intros'];
const STICKER_TYPES = ['image/png', 'image/jpeg', 'image/gif'];
const STICKER_MAX = 300 * 1024;

const INTRO_HELP = {
  waiting: 'Diputar paling awal supaya penonton punya waktu masuk. Disarankan 1 menit.',
  rating: 'Pemutaran rating / klasifikasi usia film. Isi link dan durasi sesuai berkasnya.',
  atmos: 'Animasi Dolby Atmos. Isi link dan durasi sesuai berkasnya.'
};

/** Dilempar saat host menekan "Batal" pada konfirmasi: bukan kesalahan, jadi tanpa toast. */
class Cancelled extends Error {}

let onTab = () => {};
let current = 'rooms';
let renderId = 0;
const openRooms = new Set(); // kode room yang daftar pesertanya sedang dibuka

export function initDashboard(options) {
  onTab = options.onTab;
  document.querySelectorAll('[data-dash-tab]').forEach(button => {
    button.addEventListener('click', () => selectTab(button.dataset.dashTab));
  });
  initMovieForm();
  initStickerForm();
}

export function showDashboard(tab) {
  $('dashboardView').hidden = false;
  selectTab(TABS.includes(tab) ? tab : 'rooms', false);
}

export function hideDashboard() {
  renderId++;
  $('dashboardView').hidden = true;
}

function selectTab(tab, notify = true) {
  current = tab;
  document.querySelectorAll('[data-dash-tab]').forEach(button => {
    button.classList.toggle('active', button.dataset.dashTab === tab);
  });
  $('dashPane').replaceChildren();
  if (notify) onTab(tab);
  render();
}

function render() {
  const id = ++renderId;
  const pane = $('dashPane');
  if (!pane.children.length) pane.replaceChildren(el('p', { class: 'muted', text: 'Memuat…' }));
  const view = { rooms: renderRooms, movies: renderMovies, stickers: renderStickers, intros: renderIntros }[current];
  return view()
    .then(nodes => { if (id === renderId) pane.replaceChildren(...nodes); })
    .catch(err => { if (id === renderId) pane.replaceChildren(el('div', { class: 'alert', text: err.message })); });
}

/** Menjalankan aksi tombol lalu memuat ulang tab; tombol dipulihkan bila gagal. */
async function run(button, task) {
  button.disabled = true;
  try {
    await task();
    await render();
  } catch (err) {
    if (!(err instanceof Cancelled)) toast(err.message, 'error');
    button.disabled = false;
  }
}

const actionButton = (label, task, cls = '') =>
  el('button', { class: `btn btn-sm ${cls}`.trim(), type: 'button', text: label, onclick: e => run(e.currentTarget, task) });

const pageHead = (title, ...actions) =>
  el('div', { class: 'page-head' }, el('h2', { text: title }), el('div', { class: 'row-gap' }, ...actions));

const reloadButton = () => el('button', { class: 'btn btn-sm', type: 'button', text: '↻ Segarkan', onclick: render });

const statusBadge = (on, yes, no) => el('span', { class: `status ${on ? 'on' : 'off'}`, text: on ? yes : no });

/* =====================================================================
 * Tab 1: Room & peserta
 * ===================================================================== */
async function renderRooms() {
  const { rooms } = await api('host_rooms');
  const head = pageHead(`Room Saya (${rooms.length})`,
    reloadButton(),
    el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '+ Buat Room', onclick: () => openCreate() }));
  return [head, ...(rooms.length
    ? rooms.map(roomPanel)
    : [el('div', { class: 'empty', text: 'Belum ada room. Klik "+ Buat Room" untuk memulai.' })])];
}

function roomPanel(room) {
  const active = room.status === 'active';
  const online = room.members.filter(m => m.online).length;
  const invite = `${location.origin}${location.pathname}?join=${room.room_code}`;

  const publicToggle = el('input', { type: 'checkbox' });
  publicToggle.checked = room.is_public;
  publicToggle.addEventListener('change', () => run(publicToggle, () =>
    api('room_update', { room_code: room.room_code, is_public: publicToggle.checked })));

  const peopleList = el('ul', { class: 'people' }, ...(room.members.length
    ? room.members.map(m => memberRow(room, m))
    : [el('li', { class: 'muted', text: 'Belum ada peserta.' })]));
  const people = el('details', { class: 'people-box' },
    el('summary', { text: `Peserta (${room.members.length}) • ${online} online` }), peopleList);
  people.open = openRooms.has(room.room_code);
  people.addEventListener('toggle', () => {
    if (people.open) openRooms.add(room.room_code);
    else openRooms.delete(room.room_code);
  });

  return el('article', { class: `panel room-panel${active ? '' : ' is-off'}` },
    el('div', { class: 'room-panel-head' },
      el('div', { class: 'grow' },
        el('strong', { text: room.room_name }),
        el('div', { class: 'muted', text: `🎬 ${room.movie_title}` }),
        el('div', { class: 'room-meta' },
          statusBadge(active, 'Aktif', 'Nonaktif'),
          el('button', { class: 'code-badge', type: 'button', text: room.room_code, title: 'Salin kode room', onclick: () => copyText(room.room_code, 'Kode room disalin.') }),
          el('label', { class: 'check inline' }, publicToggle, el('span', { text: 'Tampil di daftar room' })))),
      el('div', { class: 'row-gap wrap' },
        active && el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: 'Buka', onclick: () => join(room.room_code).catch(err => toast(err.message, 'error')) }),
        el('button', { class: 'btn btn-sm', type: 'button', text: '🔗 Undangan', onclick: () => copyText(invite, 'Link undangan disalin.') }),
        active
          ? actionButton('Nonaktifkan', async () => {
            if (!confirm(`Nonaktifkan "${room.room_name}"? Penonton yang sedang menonton akan keluar.`)) throw new Cancelled();
            await api('room_update', { room_code: room.room_code, active: false });
          }, 'btn-danger')
          : actionButton('Aktifkan', () => api('room_update', { room_code: room.room_code, active: true }), 'btn-primary'))),
    people);
}

function memberRow(room, member) {
  const act = (op, label, cls, confirmText) => actionButton(label, async () => {
    if (confirmText && !confirm(confirmText)) throw new Cancelled();
    await api('member_admin', { room_code: room.room_code, user_id: member.user_id, op });
  }, cls);

  const state = member.is_host ? null
    : member.kicked ? el('span', { class: 'status off', text: 'Dikeluarkan' })
    : el('span', { class: `status ${member.online ? 'on' : 'idle'}`, text: member.online ? 'Online' : 'Offline' });

  return el('li', { class: 'member-row' },
    el('span', { class: 'member-avatar', text: member.avatar }),
    el('span', { class: 'grow name', text: member.name }),
    member.is_host && el('span', { class: 'host-tag', text: 'HOST' }),
    state,
    !member.is_host && el('span', { class: 'row-gap' },
      member.kicked
        ? act('allow', 'Izinkan lagi', '')
        : act('kick', 'Keluarkan', 'btn-danger', `Keluarkan ${member.name} dari room?`),
      act('remove', 'Hapus', '', `Hapus ${member.name} dari daftar peserta? Ia bisa masuk lagi dengan kode room.`)));
}

/* =====================================================================
 * Tab 2: Katalog film (tambah, ubah, hapus)
 * ===================================================================== */
async function renderMovies() {
  const { movies } = await api('catalog_admin');
  const head = pageHead(`Katalog Film (${movies.length})`,
    reloadButton(),
    el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '+ Tambah Film', onclick: () => openMovieForm(null) }));
  if (!movies.length) return [head, el('div', { class: 'empty', text: 'Belum ada film. Klik "+ Tambah Film".' })];

  const rows = movies.map(m => el('tr', {},
    el('td', {}, el('strong', { text: m.title }), el('div', { class: 'muted', text: m.category })),
    el('td', { class: 'nowrap', text: [m.year, m.imdb_score && `IMDb ${m.imdb_score.toFixed(1)}`, m.duration].filter(Boolean).join(' • ') || '—' }),
    el('td', { text: m.subtitle_url ? `✓ ${m.subtitle_label}` : '—' }),
    el('td', {}, statusBadge(m.active, 'Aktif', 'Nonaktif'), m.featured && el('span', { class: 'status gold', text: 'Banner' })),
    el('td', {}, el('div', { class: 'row-gap wrap' },
      el('button', { class: 'btn btn-sm', type: 'button', text: 'Edit', onclick: () => openMovieForm(m) }),
      actionButton(m.active ? 'Nonaktifkan' : 'Aktifkan', async () => {
        await api('catalog_save', { ...m, active: !m.active });
        refreshCatalog();
      }),
      actionButton('Hapus', async () => {
        if (!confirm(`Hapus "${m.title}" dari katalog? Room yang sedang menayangkannya tidak terpengaruh.`)) throw new Cancelled();
        await api('catalog_delete', { id: m.id });
        refreshCatalog();
      }, 'btn-danger')))));

  return [head, el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {}, ...['Film', 'Info', 'Subtitle', 'Status', 'Aksi'].map(h => el('th', { text: h })))),
    el('tbody', {}, ...rows)))];
}

const MOVIE_FIELDS = {
  mfTitle: 'title', mfCategory: 'category', mfDuration: 'duration', mfScore: 'imdb_score', mfYear: 'year',
  mfDesc: 'description', mfVideo: 'video_url', mfType: 'video_type', mfPoster: 'poster', mfBackdrop: 'backdrop',
  mfSub: 'subtitle_url', mfSubLabel: 'subtitle_label'
};

function openMovieForm(movie) {
  $('movieFormTitle').textContent = movie ? 'Edit Film' : 'Tambah Film';
  $('mfId').value = movie?.id || '';
  for (const [id, key] of Object.entries(MOVIE_FIELDS)) $(id).value = movie?.[key] ?? '';
  $('mfActive').checked = movie ? movie.active : true;
  $('mfFeatured').checked = Boolean(movie?.featured);
  showError($('mfError'));
  $('movieFormDialog').showModal();
}

function initMovieForm() {
  $('movieForm').addEventListener('submit', async event => {
    event.preventDefault();
    showError($('mfError'));
    const payload = { id: $('mfId').value, active: $('mfActive').checked, featured: $('mfFeatured').checked };
    for (const [id, key] of Object.entries(MOVIE_FIELDS)) payload[key] = $(id).value.trim();
    await withBusy(event.submitter, 'Menyimpan…', async () => {
      try {
        await api('catalog_save', payload);
        $('movieFormDialog').close();
        toast('Film disimpan.');
        refreshCatalog();
        render();
      } catch (err) {
        showError($('mfError'), err.message);
      }
    });
  });
}

/* =====================================================================
 * Tab 3: Stiker (PNG / JPG / GIF)
 * ===================================================================== */
async function renderStickers() {
  const { stickers } = await api('sticker_admin');
  const head = pageHead(`Stiker (${stickers.length})`,
    reloadButton(),
    el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '+ Tambah Stiker', onclick: () => openStickerForm(null) }));
  if (!stickers.length) return [head, el('div', { class: 'empty', text: 'Belum ada stiker. Klik "+ Tambah Stiker".' })];

  const cards = stickers.map(s => el('article', { class: `panel sticker-card${s.active ? '' : ' is-off'}` },
    el('div', { class: 'sticker-thumb' }, el('img', { src: stickerSource(s), alt: s.name, loading: 'lazy', referrerpolicy: 'no-referrer' })),
    el('strong', { text: s.name }),
    el('small', { class: 'muted', text: s.id }),
    statusBadge(s.active, 'Aktif', 'Nonaktif'),
    el('div', { class: 'row-gap wrap center' },
      el('button', { class: 'btn btn-sm', type: 'button', text: 'Edit', onclick: () => openStickerForm(s) }),
      actionButton(s.active ? 'Nonaktifkan' : 'Aktifkan', () => api('sticker_save', { id: s.id, name: s.name, active: !s.active })),
      actionButton('Hapus', async () => {
        if (!confirm(`Hapus stiker "${s.name}"? Chat lama yang memakainya akan menampilkan "stiker tidak tersedia".`)) throw new Cancelled();
        await api('sticker_delete', { id: s.id });
      }, 'btn-danger'))));
  return [head, el('div', { class: 'sticker-grid' }, ...cards)];
}

let pendingSticker = null; // berkas yang dipilih tapi belum diunggah
let previewUrl = '';

function setStickerPreview(src) {
  const img = $('sfPreview');
  img.hidden = !src;
  $('sfPreviewHint').hidden = Boolean(src);
  if (src) img.src = src;
  else img.removeAttribute('src');
}

function clearPendingSticker() {
  pendingSticker = null;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  $('sfFile').value = '';
}

function openStickerForm(sticker) {
  clearPendingSticker();
  $('stickerFormTitle').textContent = sticker ? 'Edit Stiker' : 'Tambah Stiker';
  $('sfId').value = sticker?.id || '';
  $('sfName').value = sticker?.name || '';
  $('sfUrl').value = '';
  $('sfActive').checked = sticker ? sticker.active : true;
  $('sfUrl').placeholder = sticker ? 'Kosongkan untuk mempertahankan gambar saat ini' : 'https://... atau nama-file.png';
  setStickerPreview(sticker ? stickerSource(sticker) : '');
  showError($('sfError'));
  $('stickerFormDialog').showModal();
}

function initStickerForm() {
  $('sfFile').addEventListener('change', () => {
    const file = $('sfFile').files[0];
    clearPendingSticker();
    if (!file) return;
    if (!STICKER_TYPES.includes(file.type)) {
      $('sfFile').value = '';
      return showError($('sfError'), 'Format harus PNG, JPG, atau GIF.');
    }
    if (file.size > STICKER_MAX) {
      $('sfFile').value = '';
      return showError($('sfError'), `Ukuran ${Math.round(file.size / 1024)} KB melebihi batas 300 KB.`);
    }
    showError($('sfError'));
    pendingSticker = file;
    previewUrl = URL.createObjectURL(file);
    $('sfUrl').value = '';
    setStickerPreview(previewUrl);
  });

  $('sfUrl').addEventListener('input', () => {
    const value = $('sfUrl').value.trim();
    if (!value) return;
    clearPendingSticker();
    setStickerPreview(stickerSource({ file: value }));
  });
  $('sfPreview').addEventListener('error', () => {
    $('sfPreview').hidden = true;
    $('sfPreviewHint').hidden = false;
    $('sfPreviewHint').textContent = 'Gambar tidak bisa ditampilkan';
  });
  $('stickerFormDialog').addEventListener('close', clearPendingSticker);

  $('stickerForm').addEventListener('submit', async event => {
    event.preventDefault();
    showError($('sfError'));
    const payload = { id: $('sfId').value, name: $('sfName').value.trim(), active: $('sfActive').checked };
    await withBusy(event.submitter, 'Menyimpan…', async () => {
      try {
        if (pendingSticker) {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Berkas tidak bisa dibaca.'));
            reader.readAsDataURL(pendingSticker);
          });
          payload.upload = { mime: pendingSticker.type, data: dataUrl.split(',')[1] };
        } else {
          payload.file = $('sfUrl').value.trim();
        }
        await api('sticker_save', payload);
        $('stickerFormDialog').close();
        toast('Stiker disimpan.');
        render();
      } catch (err) {
        showError($('sfError'), err.message);
      }
    });
  });
}

/* =====================================================================
 * Tab 4: Intro (link + durasi)
 * ===================================================================== */
async function renderIntros() {
  const { intros } = await api('intros');
  return [
    pageHead('Intro Sebelum Film', reloadButton()),
    el('p', { class: 'muted', text: 'Isi link video (MP4 atau YouTube) dan durasinya. Saat membuat room atau sebelum memulai film, host mencentang intro yang ingin diputar; urutannya selalu Menunggu Penonton → Rating → Dolby Atmos → film.' }),
    ...intros.map(introCard)
  ];
}

function introCard(intro) {
  const url = el('input', { class: 'input', type: 'url', placeholder: 'https://… (kosongkan bila tidak dipakai)', 'aria-label': `Link intro ${intro.name}` });
  url.value = intro.url;
  const duration = el('input', { class: 'input', placeholder: 'mm:ss, mis. 01:00', 'aria-label': `Durasi intro ${intro.name}` });
  duration.value = formatTime(intro.duration);

  const save = actionButton('Simpan', async () => {
    const seconds = parseClock(duration.value);
    if (!(seconds >= 1 && seconds <= 3600)) throw new Error('Durasi tidak valid. Pakai mm:ss, mis. 01:00 (maks 60 menit).');
    await api('intro_save', { intro_key: intro.key, url: url.value.trim(), duration: seconds });
    toast(`Intro "${intro.name}" disimpan.`);
  }, 'btn-primary');

  return el('article', { class: 'panel intro-card' },
    el('div', { class: 'room-panel-head' },
      el('div', { class: 'grow' }, el('strong', { text: intro.name }), el('div', { class: 'muted', text: INTRO_HELP[intro.key] || '' })),
      statusBadge(intro.configured, 'Siap dipakai', 'Belum diisi')),
    el('div', { class: 'form-grid' },
      el('label', { class: 'field span-2' }, 'Link video', url),
      el('label', { class: 'field' }, 'Durasi', duration),
      el('div', { class: 'row-gap end' },
        /^https?:\/\//i.test(intro.url) && el('a', { class: 'btn btn-sm', href: intro.url, target: '_blank', rel: 'noopener noreferrer', text: 'Buka link ↗' }),
        save)));
}
