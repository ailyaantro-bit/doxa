// Halaman setelah login: katalog ala Netflix, daftar room, dan dialog gabung/buat room.
import { api } from './api.js';
import { loadIntroOptions, pickedIntros, renderIntroPicks } from './intro.js';
import { $, el, setParams, showError, toast, withBusy } from './utils.js';

const REFRESH_MS = 30000;

let user = null;
let movies = [];
let rooms = [];
let onEnterRoom = () => {};
let refreshTimer = null;
let joinRoomId = '';

export const getMovies = () => movies;

export function initCatalog(options) {
  onEnterRoom = options.onEnterRoom;

  $('searchInput').addEventListener('input', renderShelves);
  $('btnRefresh').addEventListener('click', e => withBusy(e.currentTarget, 'Memuat…', refresh));
  $('btnOpenJoin').addEventListener('click', () => openJoin());
  $('btnOpenCreate').addEventListener('click', () => openCreate());
  $('createMovie').addEventListener('change', () => {
    $('createCustom').hidden = $('createMovie').value !== '';
  });
  // Parameter ?movie=ID ikut hilang saat dialog detail film ditutup
  $('movieDialog').addEventListener('close', () => setParams({ movie: '' }));
  $('joinForm').addEventListener('submit', submitJoin);
  $('createForm').addEventListener('submit', submitCreate);

  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.addEventListener('click', event => {
      // Klik pada backdrop atau tombol "Batal" menutup dialog
      if (event.target === dialog || event.target.closest('[data-close]')) dialog.close();
    });
  });
}

export async function showCatalog(currentUser) {
  user = currentUser;
  $('catalogView').hidden = false;
  renderNav(user);

  if (!movies.length) $('shelves').replaceChildren(el('div', { class: 'shelf' }, el('p', { class: 'muted', text: 'Memuat katalog…' })));
  await refresh();
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => { if (!document.hidden) refresh(true); }, REFRESH_MS);
}

/** Bilah navigasi dipakai bersama oleh katalog, profil, dan dashboard. */
export function renderNav(currentUser) {
  user = currentUser;
  $('navAvatar').textContent = user.avatar;
  $('navName').textContent = user.name;
  $('navRole').textContent = user.role === 'host' ? 'Host' : 'Penonton';
  $('navRole').classList.toggle('host', user.role === 'host');
  $('btnOpenCreate').hidden = user.role !== 'host';
  $('navDashboard').hidden = user.role !== 'host';
}

export const refreshCatalog = (silent = true) => refresh(silent);

export function openMovieById(id) {
  const movie = movies.find(m => m.id === id);
  if (movie) openMovie(movie);
}

/** Mengisi kolom cari (dari parameter ?q=) dan menyaring rak. */
export function setSearch(query) {
  $('searchInput').value = query;
  if (!movies.length) return;
  renderHero();
  renderShelves();
}

export function hideCatalog() {
  clearInterval(refreshTimer);
  $('catalogView').hidden = true;
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
}

export function resetCatalog() {
  hideCatalog();
  user = null;
  movies = [];
  rooms = [];
  $('searchInput').value = '';
}

async function refresh(silent = false) {
  try {
    const data = await api('home');
    if (!user) return;
    const changed = JSON.stringify(movies) !== JSON.stringify(data.movies);
    movies = data.movies;
    rooms = data.rooms;
    renderRooms();
    // Hindari me-render ulang rak (posisi scroll hilang) bila katalog tidak berubah
    if (changed || silent !== true) {
      renderHero();
      renderShelves();
    }
  } catch (err) {
    if (silent !== true) toast(err.message, 'error');
  }
}

/* ---------- Komponen ---------- */
function poster(title, src, className = '') {
  const hue = [...title].reduce((sum, ch) => sum + ch.charCodeAt(0) * 7, 0) % 360;
  const node = el('div', { class: `poster ${className}`, style: `--hue:${hue}` },
    el('span', { class: 'poster-title', text: title }));
  if (/^(https?:\/\/|assets\/)/.test(src || '')) {
    const img = el('img', { class: 'poster-img', alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => img.remove());
    img.src = src;
    node.append(img);
  }
  return node;
}

function metaLine(movie, full = false) {
  return el('div', { class: 'meta' },
    movie.imdb_score && el('span', { class: 'imdb' }, el('b', { text: 'IMDb' }), `${movie.imdb_score.toFixed(1)}`),
    movie.year && el('span', { text: String(movie.year) }),
    full && movie.duration && el('span', { text: movie.duration }),
    full && el('span', { text: movie.category }));
}

function movieCard(movie) {
  return el('button', { class: 'movie-card', type: 'button', onclick: () => openMovie(movie) },
    poster(movie.title, movie.poster),
    el('strong', { text: movie.title }),
    metaLine(movie));
}

function renderHero() {
  const movie = movies.find(m => m.featured) || movies[0];
  $('hero').hidden = !movie || Boolean($('searchInput').value.trim());
  if (!movie) return;
  $('hero').replaceChildren(
    poster(movie.title, movie.backdrop || movie.poster, 'hero-art'),
    el('div', { class: 'hero-body' },
      el('h1', { text: movie.title }),
      metaLine(movie, true),
      el('p', { text: movie.description }),
      el('div', { class: 'hero-actions' },
        user.role === 'host'
          ? el('button', { class: 'btn btn-light', type: 'button', text: '▶ Buat Room', onclick: () => openCreate(movie.id) })
          : el('button', { class: 'btn btn-light', type: 'button', text: '🎟 Masukkan Kode', onclick: () => openJoin() }),
        el('button', { class: 'btn', type: 'button', text: 'ⓘ Detail', onclick: () => openMovie(movie) }))));
}

function shelf(title, list, layout = 'shelf-row') {
  return el('section', { class: 'shelf' },
    el('h2', { text: title }),
    el('div', { class: layout }, ...list.map(movieCard)));
}

function renderShelves() {
  const query = $('searchInput').value.trim().toLowerCase();
  $('hero').hidden = Boolean(query) || !movies.length;
  $('roomsSection').hidden = Boolean(query);

  if (!movies.length) {
    $('shelves').replaceChildren(el('div', { class: 'shelf' }, el('div', { class: 'empty', text: user.role === 'host' ? 'Katalog masih kosong. Tambahkan film lewat Dashboard > Film.' : 'Katalog masih kosong.' })));
    return;
  }
  if (query) {
    const found = movies.filter(m => `${m.title} ${m.category}`.toLowerCase().includes(query));
    $('shelves').replaceChildren(found.length
      ? shelf(`Hasil pencarian (${found.length})`, found, 'shelf-grid')
      : el('div', { class: 'shelf' }, el('div', { class: 'empty', text: 'Tidak ada film yang cocok.' })));
    return;
  }

  const sections = [shelf('Semua Film', movies)];
  const top = movies.filter(m => m.imdb_score).sort((a, b) => b.imdb_score - a.imdb_score);
  if (top.length > 1) sections.push(shelf('Skor IMDb Tertinggi', top.slice(0, 10)));
  const categories = [...new Set(movies.map(m => m.category))];
  if (categories.length > 1) {
    categories.forEach(c => sections.push(shelf(c, movies.filter(m => m.category === c))));
  }
  $('shelves').replaceChildren(...sections);
}

function roomCard(room) {
  const button = room.mine
    ? el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: 'Buka', onclick: () => join(room.room_code).catch(err => toast(err.message, 'error')) })
    : el('button', { class: 'btn btn-sm', type: 'button', text: '🔒 Masuk', onclick: () => openJoin(room) });
  return el('article', { class: 'room-card' },
    poster(room.movie_title, room.poster),
    el('div', { class: 'room-info' },
      el('strong', { text: room.room_name }),
      el('span', { text: `🎬 ${room.movie_title}` }),
      el('span', { text: room.mine ? `Room Anda • ${room.room_code}` : `Host: ${room.host_name}` }),
      el('span', { class: 'live', text: `● ${room.viewers} online` })),
    button);
}

function renderRooms() {
  const empty = user.role === 'host'
    ? 'Belum ada room aktif. Klik "+ Buat Room" untuk memulai.'
    : 'Belum ada room yang tayang. Kalau sudah punya kode dari host, klik "Masukkan Kode".';
  $('roomsList').replaceChildren(...(rooms.length ? rooms.map(roomCard) : [el('div', { class: 'empty', text: empty })]));
}

function openMovie(movie) {
  const dialog = $('movieDialog');
  const showing = rooms.filter(r => r.movie_title === movie.title);
  dialog.replaceChildren(el('div', { class: 'movie-detail' },
    poster(movie.title, movie.poster),
    el('div', { class: 'movie-detail-body' },
      el('h3', { text: movie.title }),
      metaLine(movie, true),
      el('p', { text: movie.description || 'Belum ada deskripsi.' }),
      el('div', { class: 'movie-actions' },
        user.role === 'host' && el('button', { class: 'btn btn-primary', type: 'button', text: '▶ Buat Room Film Ini', onclick: () => { dialog.close(); openCreate(movie.id); } }),
        user.role !== 'host' && el('button', { class: 'btn btn-primary', type: 'button', text: '🎟 Masukkan Kode Host', onclick: () => { dialog.close(); openJoin(); } }),
        el('button', { class: 'btn', type: 'button', text: 'Tutup', 'data-close': '' })),
      el('div', { class: 'movie-rooms' },
        el('h4', { text: showing.length ? 'Sedang tayang di room' : 'Belum ada room yang menayangkan film ini.' }),
        ...showing.map(roomCard)))));
  dialog.showModal();
  setParams({ movie: movie.id });
}

/* ---------- Gabung & buat room ---------- */
export function openJoin(room = null, prefill = '') {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  joinRoomId = room?.room_id || '';
  $('joinTitle').textContent = room ? room.room_name : 'Gabung Room';
  $('joinHint').textContent = room
    ? `Minta kode room ini kepada ${room.host_name}.`
    : 'Masukkan kode yang diberikan host.';
  $('joinCode').value = prefill;
  showError($('joinError'));
  $('joinDialog').showModal();
}

export async function join(code, roomId = '') {
  const data = await api('join_room', { room_code: code, room_id: roomId });
  onEnterRoom(data.studio);
}

async function submitJoin(event) {
  event.preventDefault();
  showError($('joinError'));
  await withBusy(event.submitter, 'Memeriksa…', async () => {
    try {
      await join($('joinCode').value.trim().toUpperCase(), joinRoomId);
    } catch (err) {
      showError($('joinError'), err.message);
    }
  });
}

/** Mengisi <select> film; nilai kosong berarti link manual. */
export function fillMovieSelect(select, selected) {
  select.replaceChildren(
    ...movies.map(m => el('option', { value: m.id, text: m.title })),
    el('option', { value: '', text: '➕ Link manual (YouTube / MP4)' }));
  if (selected !== undefined) select.value = selected;
}

export function openCreate(movieId) {
  fillMovieSelect($('createMovie'), movieId);
  $('createCustom').hidden = $('createMovie').value !== '';
  showError($('createError'));
  $('createDialog').showModal();
  $('createIntros').replaceChildren(el('span', { class: 'muted', text: 'Memuat intro…' }));
  loadIntroOptions().then(() => renderIntroPicks($('createIntros')));
}

async function submitCreate(event) {
  event.preventDefault();
  showError($('createError'));
  await withBusy(event.submitter, 'Menyiapkan…', async () => {
    try {
      const movieId = $('createMovie').value;
      const data = await api('create_room', {
        room_name: $('createName').value.trim(),
        movie_id: movieId,
        movie_title: $('createTitle').value.trim(),
        video_url: movieId ? '' : $('createUrl').value.trim(),
        subtitle_url: movieId ? '' : $('createSub').value.trim(),
        intro_keys: pickedIntros($('createIntros')),
        is_public: $('createPublic').checked
      });
      $('createForm').reset();
      onEnterRoom(data.studio);
    } catch (err) {
      showError($('createError'), err.message);
    }
  });
}
