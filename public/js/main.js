// Titik masuk aplikasi: mengatur perpindahan antar halaman dan parameter URL.
//
// Parameter URL yang dikenali:
//   ?join=NB-XXXXXX   buka dialog gabung dengan kode terisi (alias: ?room=)
//   ?movie=MOV-01     buka detail film
//   ?q=kata           isi pencarian katalog
//   ?page=profile     halaman profil   | ?page=dashboard  dashboard host
//   ?tab=rooms|movies|stickers|intros   tab dashboard (bersama page=dashboard)
//   ?create=MOV-01    (host) buka dialog buat room dengan film terpilih; ?create=1 tanpa film
import { api, hasToken, setToken, setUnauthorizedHandler } from './api.js';
import { initAuth, showAuth } from './auth.js';
import {
  hideCatalog, initCatalog, join, openCreate, openJoin, openMovieById,
  renderNav, resetCatalog, setSearch, showCatalog
} from './catalog.js';
import { initChat } from './chat.js';
import { hideDashboard, initDashboard, showDashboard } from './dashboard.js';
import { hideProfile, initProfile, showProfile } from './profile.js';
import { enterStudio, forgetRoom, initStudio, leaveStudio, savedRoomCode } from './studio.js';
import { $, setParams, toast } from './utils.js';

const PAGES = ['catalog', 'profile', 'dashboard'];

let user = null;
let page = 'catalog';
let dashTab = 'rooms';
let inStudio = false;

const query = () => new URLSearchParams(location.search);
const cleanCode = value => String(value || '').trim().toUpperCase().slice(0, 20);
const inviteCode = () => cleanCode(query().get('join') || query().get('room'));

function signOut(message = '', { clearUrl = false } = {}) {
  user = null; // dikosongkan dulu agar leaveStudio tidak membuka halaman lagi
  inStudio = false;
  leaveStudio({ notify: false });
  forgetRoom();
  setToken('');
  resetCatalog();
  hideProfile();
  hideDashboard();
  $('appShell').hidden = true;
  if (clearUrl) setParams({ page: '', tab: '', q: '', movie: '', create: '' });
  showAuth(message);
}

/** Menampilkan satu halaman (katalog / profil / dashboard) dan menyamakan URL-nya. */
function showPage(name, { tab = dashTab, push = false } = {}) {
  if (!user) return Promise.resolve();
  if (!PAGES.includes(name) || (name === 'dashboard' && user.role !== 'host')) name = 'catalog';
  page = name;
  inStudio = false;

  $('appShell').hidden = false;
  hideCatalog();
  hideProfile();
  hideDashboard();
  document.querySelectorAll('.catalog-only').forEach(node => { node.hidden = name !== 'catalog'; });
  $('navDashboard').classList.toggle('active', name === 'dashboard');
  $('navProfile').classList.toggle('active', name === 'profile');
  renderNav(user);

  setParams({
    page: name === 'catalog' ? '' : name,
    tab: name === 'dashboard' ? tab : '',
    ...(name === 'catalog' ? {} : { q: '', movie: '' })
  }, push);

  if (name === 'profile') { showProfile(user); return Promise.resolve(); }
  if (name === 'dashboard') { showDashboard(tab); return Promise.resolve(); }
  return showCatalog(user);
}

/** Menerapkan ?q=, ?movie=, dan ?create= setelah katalog termuat. */
async function applyDeepLinks(loading) {
  await loading;
  if (!user || page !== 'catalog' || inStudio) return;
  const params = query();
  setSearch(params.get('q') || '');
  const movie = params.get('movie');
  if (movie) openMovieById(movie);
  const create = params.get('create');
  if (create) {
    setParams({ create: '' });
    if (user.role === 'host') openCreate(create === '1' ? undefined : create);
  }
}

async function start(signedInUser) {
  user = signedInUser;
  $('authView').hidden = true;

  const params = query();
  dashTab = params.get('tab') || 'rooms';
  const loading = showPage(params.get('page') || 'catalog', { tab: dashTab });

  // Link undangan: buka dialog kode yang sudah terisi
  const invited = inviteCode();
  if (invited) {
    setParams({ join: '', room: '' });
    openJoin(null, invited);
    return;
  }
  // Setelah refresh, masuk kembali ke room sebelumnya
  const saved = savedRoomCode();
  if (saved) {
    await loading; // daftar film diperlukan untuk panel host
    try {
      await join(saved);
      return;
    } catch (err) {
      forgetRoom();
      toast(err.message, 'error');
    }
  }
  applyDeepLinks(loading);
}

async function boot() {
  initAuth(start);
  initChat();
  initProfile({ onUpdate: updated => { user = updated; renderNav(updated); } });
  initDashboard({ onTab: tab => { dashTab = tab; setParams({ tab }); } });
  // Keluar dari room kembali ke halaman asal (katalog, dashboard, atau profil)
  initStudio({ onExit: () => { if (user) showPage(page, { tab: dashTab }); } });
  initCatalog({
    onEnterRoom: studio => {
      inStudio = true;
      hideCatalog();
      hideProfile();
      hideDashboard();
      $('appShell').hidden = true;
      enterStudio(studio, user);
    }
  });

  $('navBrand').addEventListener('click', () => showPage('catalog', { push: true }));
  $('navProfile').addEventListener('click', () => showPage('profile', { push: true }));
  $('navDashboard').addEventListener('click', () => showPage('dashboard', { push: true }));
  $('btnLogout').addEventListener('click', () => {
    api('logout').catch(() => {});
    signOut('', { clearUrl: true });
  });
  setUnauthorizedHandler(message => { if (user) signOut(message); });

  let searchTimer;
  $('searchInput').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { if (page === 'catalog') setParams({ q: $('searchInput').value.trim() }); }, 300);
  });

  // Tombol kembali/maju browser mengikuti parameter URL
  window.addEventListener('popstate', () => {
    if (!user || inStudio) return;
    const params = query();
    dashTab = params.get('tab') || dashTab;
    showPage(params.get('page') || 'catalog', { tab: dashTab }).then(() => applyDeepLinks());
  });

  if (!hasToken()) {
    $('bootView').hidden = true;
    return showAuth();
  }
  try {
    const data = await api('me');
    $('bootView').hidden = true;
    start(data.user);
  } catch (err) {
    $('bootView').hidden = true;
    if (err.code === 'UNAUTHORIZED') setToken('');
    showAuth(err.message);
  }
}

boot();
