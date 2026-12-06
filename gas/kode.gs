/**
 * NobarStudio — Backend Google Apps Script
 *
 * Urutan pemasangan:
 *   1. Jalankan setupSheets() sekali (aman diulang; hanya menambah yang belum ada).
 *   2. Project Settings > Script Properties:
 *        PROXY_SECRET      = string acak panjang (harus sama dengan di file .env)
 *        HOST_INVITE_CODE  = kode rahasia untuk mendaftar sebagai HOST (opsional)
 *   3. Jalankan authorizeDrive() sekali (izin Google Drive untuk unggah stiker).
 *   4. Deploy > Web app (Execute as: Me, Who has access: Anyone).
 *
 * Menjadikan akun lama sebagai HOST: ubah kolom `role` di sheet Users menjadi `host`,
 * lalu minta user tersebut login ulang.
 */

const SHEET_NAMES = {
  USERS: 'Users',
  CATALOG: 'Katalog',
  STUDIOS: 'Studios',
  CHATS: 'Chats',
  MEMBERS: 'Members',
  STICKERS: 'Stickers',
  INTROS: 'Intros'
};

const SCHEMAS = {
  Users: ['user_id', 'username', 'display_name', 'password_hash', 'salt', 'avatar', 'color',
    'token', 'token_expires', 'created_at', 'role'],
  Katalog: ['id', 'title', 'category', 'poster', 'video_url', 'video_type', 'duration', 'active',
    'description', 'imdb_score', 'year', 'backdrop', 'featured', 'subtitle_url', 'subtitle_label'],
  Studios: ['room_code', 'room_name', 'host_id', 'host_name', 'movie_title', 'video_url',
    'video_type', 'is_playing', 'current_time', 'updated_at', 'control_mode', 'is_public',
    'room_id', 'poster', 'rev', 'status', 'created_at', 'subtitle_url', 'subtitle_label', 'intros'],
  Chats: ['timestamp', 'room_code', 'user_id', 'sender', 'avatar', 'type', 'message'],
  Members: ['room_code', 'user_id', 'name', 'avatar', 'color', 'is_host', 'peer_id', 'last_seen', 'kicked'],
  Stickers: ['sticker_id', 'name', 'file', 'active'],
  Intros: ['intro_key', 'name', 'url', 'duration']
};

const LIMITS = {
  SESSION_MS: 7 * 24 * 60 * 60 * 1000,
  ONLINE_MS: 20000,
  CHAT_KEEP: 40,
  CHAT_MAX_CHARS: 300,
  CHAT_MAX_ROWS: 800,
  COUNTDOWN_MAX_S: 10,
  STICKER_MAX_BYTES: 300 * 1024
};

// Urutan tetap: intro diputar sesuai urutan ini sebelum film
const INTRO_KEYS = ['waiting', 'rating', 'atmos'];
const INTRO_DEFAULTS = {
  waiting: { name: 'Menunggu Penonton', duration: 60 },
  rating: { name: 'Rating Film', duration: 10 },
  atmos: { name: 'Dolby Atmos', duration: 15 }
};
const STICKER_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'];
const STICKER_FOLDER = 'NobarStudio Stickers';

const REACTIONS = ['🍿', '😂', '😱', '😭', '❤️', '🔥', '👏'];
const REQUESTS = {
  pause: 'minta dijeda sebentar',
  rewind: 'minta diulang sedikit',
  volume: 'bilang suara filmnya bermasalah',
  ready: 'sudah siap menonton'
};
const AVATARS = ['🍿', '🎬', '🦊', '🐼', '🚀', '🎧', '😎', '🤩', '😂', '🥳', '😴', '🤓', '🧐', '😈', '👻', '🤖', '👽', '🦄', '🐱', '🐶', '🐰', '🐻', '🐨', '🐯', '🦁', '🐸', '🐵', '🐧', '🦉', '🐙', '🦖', '🐢', '🌟', '🔥', '💎', '🎮', '🎸', '🍕', '🍩', '⚡'];

// =========================================================================
// 1. SETUP & MIGRASI SHEET (jalankan manual dari editor)
// =========================================================================
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  Object.keys(SCHEMAS).forEach(name => {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);

    const lastCol = sheet.getLastColumn();
    const headers = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    const missing = SCHEMAS[name].filter(h => headers.indexOf(h) === -1);
    if (missing.length) {
      sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
    }
    sheet.getRange(1, 1, 1, headers.length + missing.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  });

  seedCatalog_();
  seedStickers_();
  seedIntros_();
  CacheService.getScriptCache().removeAll(['catalog', 'stickers']);
}

/**
 * Jalankan SEKALI dari editor setelah memasang versi ini. Fungsi ini hanya memicu
 * jendela izin Google Drive (dipakai untuk menyimpan stiker hasil unggahan).
 */
function authorizeDrive() {
  DriveApp.getRootFolder();
}

function sampleCatalog_() {
  return [
    {
      id: 'MOV-01', title: 'Sintel (Trailer)', category: 'Fantasi',
      video_url: 'https://media.w3.org/2010/05/sintel/trailer.mp4', video_type: 'mp4',
      duration: '00:52', year: 2010, imdb_score: 7.4, featured: true,
      description: 'Seorang gadis pengembara mencari naga kecil sahabatnya yang direnggut darinya. Cuplikan film pendek buka-sumber dari Blender Foundation.',
      poster: 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8f/Sintel_poster.jpg/640px-Sintel_poster.jpg'
    },
    {
      id: 'MOV-02', title: 'Tears of Steel', category: 'Sci-Fi',
      video_url: 'https://download.blender.org/demo/movies/ToS/tears_of_steel_720p.mov', video_type: 'mp4',
      duration: '12:14', year: 2012, imdb_score: 5.5, featured: false,
      description: 'Di Amsterdam masa depan, sekelompok pejuang dan ilmuwan mencoba memperbaiki kesalahan masa lalu demi menyelamatkan dunia dari pasukan robot.',
      poster: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/70/Tears_of_Steel_poster.jpg/640px-Tears_of_Steel_poster.jpg'
    },
    {
      id: 'MOV-03', title: 'Big Buck Bunny', category: 'Animasi',
      video_url: 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4', video_type: 'mp4',
      duration: '09:56', year: 2008, imdb_score: 6.4, featured: false,
      description: 'Kelinci raksasa yang baik hati akhirnya kehilangan kesabaran setelah diganggu tiga hewan pengerat jahil, lalu menyusun pembalasan yang kocak.',
      poster: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c5/Big_buck_bunny_poster_big.jpg/640px-Big_buck_bunny_poster_big.jpg'
    },
    {
      id: 'MOV-04', title: 'Elephants Dream', category: 'Animasi',
      video_url: 'https://download.blender.org/ED/elephantsdream-720-h264-st-aac.mov', video_type: 'mp4',
      duration: '10:53', year: 2006, imdb_score: 5.6, featured: false,
      description: 'Dua tokoh menjelajahi dunia mesin raksasa yang ganjil, dan masing-masing melihat kenyataan dengan cara yang sangat berbeda.',
      poster: ''
    }
  ];
}

function seedCatalog_() {
  const t = table_(SHEET_NAMES.CATALOG);
  if (t.rows.length === 0) {
    sampleCatalog_().forEach(m => t.append(Object.assign({ active: true, backdrop: '' }, m)));
  }
}

/**
 * Opsional, untuk spreadsheet versi lama: link contoh gtv-videos-bucket sudah tidak
 * bisa diputar. Fungsi ini hanya memperbarui baris MOV-01..03 yang masih memakai link itu.
 */
function repairOldSampleCatalog() {
  const t = table_(SHEET_NAMES.CATALOG);
  sampleCatalog_().forEach(sample => {
    const row = t.rows.filter(r => r.id === sample.id)[0];
    if (row && String(row.video_url).indexOf('gtv-videos-bucket') !== -1) {
      t.update(row, sample);
    }
  });
  CacheService.getScriptCache().remove('catalog');
}

function seedStickers_() {
  const t = table_(SHEET_NAMES.STICKERS);
  if (t.rows.length) return;
  [
    ['STK-001', 'Popcorn', 'popcorn.svg'],
    ['STK-002', 'Ngakak', 'ngakak.svg'],
    ['STK-003', 'Kaget', 'kaget.svg'],
    ['STK-004', 'Sedih', 'sedih.svg'],
    ['STK-005', 'Cinta', 'cinta.svg'],
    ['STK-006', 'Keren', 'keren.svg'],
    ['STK-007', 'Ngantuk', 'ngantuk.svg'],
    ['STK-008', 'Sssst', 'sssst.svg']
  ].forEach(s => t.append({ sticker_id: s[0], name: s[1], file: s[2], active: true }));
}

function seedIntros_() {
  const t = table_(SHEET_NAMES.INTROS);
  INTRO_KEYS.forEach(key => {
    if (t.rows.some(r => r.intro_key === key)) return;
    t.append({ intro_key: key, name: INTRO_DEFAULTS[key].name, url: '', duration: INTRO_DEFAULTS[key].duration });
  });
}

// =========================================================================
// 2. HELPER SHEET (akses berdasarkan nama header, bukan nomor kolom)
// =========================================================================

/** Mencegah teks dari user dibaca Sheets sebagai rumus, angka, atau tanggal. */
function safeCell_(value) {
  if (typeof value !== 'string') return value;
  return /^[=+\-@'0-9]|^(true|false)$/i.test(value) ? "'" + value : value;
}

function table_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('Sheet "' + name + '" belum ada. Jalankan setupSheets().');

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(String);
  const rows = values.slice(1).map((r, i) => {
    const obj = { _row: i + 2 };
    headers.forEach((h, c) => { obj[h] = r[c]; });
    return obj;
  });

  return {
    sheet,
    rows,
    append(obj) {
      sheet.appendRow(headers.map(h => (obj[h] === undefined ? '' : safeCell_(obj[h]))));
    },
    update(row, changes) {
      Object.keys(changes).forEach(key => {
        const col = headers.indexOf(key);
        if (col === -1) return;
        sheet.getRange(row._row, col + 1).setValue(safeCell_(changes[key]));
        row[key] = changes[key];
      });
    }
  };
}

function isTrue_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE';
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function fail_(message, code) {
  const err = new Error(message);
  err.expose = true;
  err.code = code;
  throw err;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) fail_('Server sedang sibuk. Coba lagi sebentar.', 'BUSY');
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

function cacheGet_(key) {
  const raw = CacheService.getScriptCache().get(key);
  return raw ? JSON.parse(raw) : null;
}

function cachePut_(key, value, seconds) {
  CacheService.getScriptCache().put(key, JSON.stringify(value), seconds);
}

/** Ambil dari cache; kalau kosong, bangun ulang di dalam lock agar tidak menimpa data baru. */
function cached_(key, seconds, build) {
  const hit = cacheGet_(key);
  if (hit !== null) return hit;
  return withLock_(() => {
    const again = cacheGet_(key);
    if (again !== null) return again;
    const value = build();
    if (value !== null) cachePut_(key, value, seconds);
    return value;
  });
}

// ----- Pembatas percobaan (anti tebak password / kode room) -----
function attempts_(key) {
  return Number(CacheService.getScriptCache().get('rl:' + key) || 0);
}

function guardAttempts_(key, max) {
  if (attempts_(key) >= max) fail_('Terlalu banyak percobaan. Tunggu 10 menit lalu coba lagi.');
}

function countAttempt_(key) {
  CacheService.getScriptCache().put('rl:' + key, String(attempts_(key) + 1), 600);
}

// =========================================================================
// 3. AUTENTIKASI
// =========================================================================
function hashPassword(password, salt) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ':' + password,
    Utilities.Charset.UTF_8
  );
  return digest.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

function publicUser_(r) {
  return {
    id: String(r.user_id),
    username: String(r.username),
    name: String(r.display_name),
    avatar: String(r.avatar || '🍿'),
    role: String(r.role).toLowerCase() === 'host' ? 'host' : 'viewer'
  };
}

function newToken_() {
  return Utilities.getUuid() + '-' + Utilities.getUuid();
}

function requireUser_(token) {
  token = String(token || '');
  if (token.length > 20 && token.length < 120) {
    const hit = cacheGet_('t:' + token);
    if (hit && hit.expires > Date.now()) return hit.user;

    const row = table_(SHEET_NAMES.USERS).rows.filter(
      r => r.token === token && Number(r.token_expires) > Date.now())[0];
    if (row) {
      const user = publicUser_(row);
      cachePut_('t:' + token, { user, expires: Number(row.token_expires) }, 300);
      return user;
    }
  }
  fail_('Sesi login telah berakhir. Silakan masuk kembali.', 'UNAUTHORIZED');
}

function actionRegister_(body) {
  const username = String(body.username || '').trim().toLowerCase();
  const displayName = String(body.display_name || '').trim().slice(0, 30);
  const password = String(body.password || '');
  const inviteCode = String(body.host_code || '').trim();

  if (!/^[a-z0-9_.]{3,24}$/.test(username)) {
    fail_('Username 3-24 karakter: huruf, angka, titik, atau garis bawah.');
  }
  if (!displayName || password.length < 6) {
    fail_('Nama tampilan wajib diisi dan password minimal 6 karakter.');
  }

  let role = 'viewer';
  if (inviteCode) {
    guardAttempts_('invite', 20);
    const expected = PropertiesService.getScriptProperties().getProperty('HOST_INVITE_CODE');
    if (!expected || inviteCode !== expected) {
      countAttempt_('invite');
      fail_('Kode undangan Host salah. Kosongkan untuk mendaftar sebagai penonton.');
    }
    role = 'host';
  }

  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    if (t.rows.some(r => String(r.username).toLowerCase() === username)) {
      fail_('Username sudah terdaftar. Gunakan username lain.');
    }
    const salt = Utilities.getUuid();
    const token = newToken_();
    const row = {
      user_id: 'USR-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
      username,
      display_name: displayName,
      password_hash: hashPassword(password, salt),
      salt,
      avatar: AVATARS.indexOf(body.avatar) !== -1 ? body.avatar : '🍿',
      color: '#e50914',
      token,
      token_expires: Date.now() + LIMITS.SESSION_MS,
      created_at: Date.now(),
      role
    };
    t.append(row);
    return { ok: true, token, user: publicUser_(row) };
  });
}

function actionLogin_(body) {
  const username = String(body.username || '').trim().toLowerCase().slice(0, 24);
  const password = String(body.password || '');
  guardAttempts_('login:' + username, 8);

  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    const row = t.rows.filter(r => String(r.username).toLowerCase() === username)[0];
    if (!row || hashPassword(password, row.salt) !== row.password_hash) {
      countAttempt_('login:' + username);
      fail_('Username atau password salah.');
    }
    if (row.token) CacheService.getScriptCache().remove('t:' + row.token);
    const token = newToken_();
    t.update(row, { token, token_expires: Date.now() + LIMITS.SESSION_MS });
    return { ok: true, token, user: publicUser_(row) };
  });
}

function actionLogout_(body) {
  const token = String(body.token || '');
  if (!token) return { ok: true };
  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    const row = t.rows.filter(r => r.token === token)[0];
    if (row) t.update(row, { token: '', token_expires: 0 });
    CacheService.getScriptCache().remove('t:' + token);
    return { ok: true };
  });
}

// =========================================================================
// 4. KATALOG, STIKER, DAFTAR ROOM
// =========================================================================
/** Sheets bisa mengubah "09:56" menjadi tipe waktu */
function durationText_(v) {
  return v instanceof Date
    ? Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'HH:mm')
    : String(v || '');
}

function movieView_(r) {
  return {
    id: String(r.id),
    title: String(r.title),
    category: String(r.category || 'Film'),
    description: String(r.description || ''),
    imdb_score: Number(r.imdb_score) || null,
    year: Number(r.year) || null,
    duration: durationText_(r.duration),
    poster: String(r.poster || ''),
    backdrop: String(r.backdrop || ''),
    featured: isTrue_(r.featured),
    video_url: String(r.video_url),
    video_type: String(r.video_type || ''),
    subtitle_url: String(r.subtitle_url || ''),
    subtitle_label: String(r.subtitle_label || '')
  };
}

function catalog_() {
  return cached_('catalog', 60, () => table_(SHEET_NAMES.CATALOG).rows
    .filter(r => isTrue_(r.active) && r.video_url)
    .map(movieView_));
}

function stickers_() {
  return cached_('stickers', 60, () => table_(SHEET_NAMES.STICKERS).rows
    .filter(r => isTrue_(r.active) && r.sticker_id && r.file)
    .map(r => ({ id: String(r.sticker_id), name: String(r.name), file: String(r.file) })));
}

/** Penonton tidak menerima video_url: link film baru diberikan setelah masuk room. */
function actionHome_(user) {
  const movies = catalog_().map(m => {
    const copy = Object.assign({}, m);
    if (user.role !== 'host') {
      delete copy.video_url;
      delete copy.video_type;
      delete copy.subtitle_url;
      delete copy.subtitle_label;
    }
    return copy;
  });
  return { ok: true, user, movies, rooms: listRooms_(user) };
}

/** Kode room TIDAK pernah dikirim ke siapa pun selain host pemiliknya. */
function listRooms_(user) {
  const studios = table_(SHEET_NAMES.STUDIOS).rows
    .filter(s => s.status === 'active' && s.room_id)
    .filter(s => s.host_id === user.id || isTrue_(s.is_public));
  if (!studios.length) return [];

  const members = table_(SHEET_NAMES.MEMBERS).rows;
  return studios.map(s => {
    const keys = members
      .filter(m => String(m.room_code) === String(s.room_code) && !isTrue_(m.kicked))
      .map(m => presenceKey_(s.room_code, m.user_id));
    const online = keys.length
      ? Object.keys(CacheService.getScriptCache().getAll(keys)).length : 0;
    const mine = s.host_id === user.id;
    return {
      room_id: String(s.room_id),
      room_name: String(s.room_name),
      host_name: String(s.host_name),
      movie_title: String(s.movie_title),
      poster: String(s.poster || ''),
      viewers: online,
      mine,
      room_code: mine ? String(s.room_code) : undefined
    };
  }).filter(r => r.mine || r.viewers > 0);
}

// =========================================================================
// 5. ROOM: STATE, KEANGGOTAAN, KEHADIRAN
// =========================================================================
function studioView_(s) {
  return {
    room_id: String(s.room_id),
    room_code: String(s.room_code),
    room_name: String(s.room_name),
    host_id: String(s.host_id),
    host_name: String(s.host_name),
    movie_title: String(s.movie_title),
    video_url: String(s.video_url),
    video_type: String(s.video_type),
    poster: String(s.poster || ''),
    is_playing: isTrue_(s.is_playing),
    position: Number(s.current_time) || 0,
    updated_at: Number(s.updated_at) || 0,
    rev: Number(s.rev) || 0,
    status: String(s.status || 'closed'),
    subtitle_url: String(s.subtitle_url || ''),
    subtitle_label: String(s.subtitle_label || ''),
    intros: parseIntros_(s.intros)
  };
}

function parseIntros_(raw) {
  try {
    const list = JSON.parse(String(raw || '[]'));
    return Array.isArray(list) ? list.map(i => ({
      key: String(i.key), name: String(i.name), url: String(i.url),
      type: String(i.type || 'mp4'), duration: Number(i.duration) || 0
    })).filter(i => i.url && i.duration > 0) : [];
  } catch (err) {
    return [];
  }
}

function findStudioRow_(t, code) {
  return t.rows.filter(s => String(s.room_code) === code)[0];
}

function getStudio_(code) {
  return cached_('s:' + code, 600, () => {
    const row = findStudioRow_(table_(SHEET_NAMES.STUDIOS), code);
    return row ? studioView_(row) : null;
  });
}

function getMembers_(code) {
  return cached_('m:' + code, 600, () => table_(SHEET_NAMES.MEMBERS).rows
    .filter(m => String(m.room_code) === code)
    .map(m => ({
      user_id: String(m.user_id),
      name: String(m.name),
      avatar: String(m.avatar),
      kicked: isTrue_(m.kicked)
    })));
}

function presenceKey_(code, userId) {
  return 'p:' + code + ':' + userId;
}

function normalizeCode_(value) {
  return String(value || '').trim().toUpperCase().slice(0, 20);
}

/** Memastikan user sudah bergabung dengan kode yang sah dan tidak dikeluarkan. */
function requireMember_(user, code) {
  const studio = getStudio_(code);
  if (!studio || studio.status !== 'active') fail_('Room sudah ditutup oleh host.', 'ROOM_CLOSED');
  const members = getMembers_(code);
  const me = members.filter(m => m.user_id === user.id)[0];
  if (!me) fail_('Anda belum bergabung ke room ini.', 'NOT_MEMBER');
  if (me.kicked) fail_('Anda dikeluarkan dari room ini oleh host.', 'KICKED');
  return { studio, members };
}

function addMember_(code, user, isHost) {
  const t = table_(SHEET_NAMES.MEMBERS);
  const row = t.rows.filter(m => String(m.room_code) === code && m.user_id === user.id)[0];
  if (row) {
    if (isTrue_(row.kicked)) fail_('Anda dikeluarkan dari room ini oleh host.', 'KICKED');
    t.update(row, { name: user.name, avatar: user.avatar, last_seen: Date.now() });
  } else {
    t.append({
      room_code: code, user_id: user.id, name: user.name, avatar: user.avatar,
      color: '', is_host: isHost, peer_id: '', last_seen: Date.now(), kicked: false
    });
  }
  CacheService.getScriptCache().remove('m:' + code);
}

function actionJoinRoom_(user, body) {
  const code = normalizeCode_(body.room_code);
  const roomId = String(body.room_id || '');
  guardAttempts_('join:' + user.id, 8);

  return withLock_(() => {
    const row = findStudioRow_(table_(SHEET_NAMES.STUDIOS), code);
    const valid = code && row && row.status === 'active' && (!roomId || row.room_id === roomId);
    if (!valid) {
      countAttempt_('join:' + user.id);
      fail_(roomId ? 'Kode tidak cocok dengan room ini.' : 'Kode room tidak ditemukan.');
    }
    addMember_(code, user, row.host_id === user.id);
    return { ok: true, studio: studioView_(row) };
  });
}

function generateCode_(existing) {
  // Tanpa huruf/angka yang mirip (0/O, 1/I/L)
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do {
    const hex = Utilities.getUuid().replace(/-/g, '');
    let chars = '';
    // Lewati digit ke-13 UUID karena nilainya selalu sama
    [0, 2, 4, 6, 20, 22].forEach(i => {
      chars += alphabet[parseInt(hex.substr(i, 2), 16) % alphabet.length];
    });
    code = 'NB-' + chars;
  } while (existing.indexOf(code) !== -1);
  return code;
}

function requireHostRole_(user, what) {
  if (user.role !== 'host') fail_('Hanya akun HOST yang bisa ' + (what || 'membuat room') + '.', 'FORBIDDEN');
}

/** Link opsional: kosong boleh, selain itu harus http(s) (atau assets/... bila local). */
function cleanUrl_(value, label, opts) {
  opts = opts || {};
  const url = String(value || '').trim();
  if (!url) {
    if (opts.required) fail_(label + ' wajib diisi.');
    return '';
  }
  const web = /^https?:\/\/\S+$/i.test(url);
  const local = opts.local && /^assets\/[\w\-. \/]+$/.test(url) && url.indexOf('..') === -1;
  if ((!web && !local) || url.length > 600) fail_(label + ' harus berupa link http:// atau https://');
  return url;
}

/** Intro dipilih host per room; link & durasinya disalin ke room supaya tidak berubah di tengah film. */
function resolveIntros_(keys) {
  const wanted = Array.isArray(keys) ? keys : [];
  const rows = table_(SHEET_NAMES.INTROS).rows;
  const out = [];
  INTRO_KEYS.forEach(key => {
    if (wanted.indexOf(key) === -1) return;
    const row = rows.filter(r => r.intro_key === key)[0];
    const url = row ? String(row.url || '') : '';
    if (!url) fail_('Intro "' + INTRO_DEFAULTS[key].name + '" belum punya link. Isi dulu di Dashboard > Intro.');
    out.push({
      key,
      name: String(row.name || INTRO_DEFAULTS[key].name),
      url,
      type: detectType_(url),
      duration: Number(row.duration) || INTRO_DEFAULTS[key].duration
    });
  });
  return out;
}

function introsJson_(list) {
  return list.length ? JSON.stringify(list) : '';
}

/** Film diambil dari katalog (berdasarkan id) atau link manual milik host. */
function resolveMedia_(body) {
  if (body.movie_id) {
    const movie = catalog_().filter(m => m.id === String(body.movie_id))[0];
    if (!movie) fail_('Film tidak ditemukan di katalog.');
    return {
      movie_title: movie.title,
      video_url: movie.video_url,
      video_type: movie.video_type || detectType_(movie.video_url),
      poster: movie.poster,
      subtitle_url: movie.subtitle_url,
      subtitle_label: movie.subtitle_label
    };
  }
  const url = String(body.video_url || '').trim();
  if (!/^https?:\/\/\S+$/i.test(url) || url.length > 600) {
    fail_('Masukkan link video yang diawali http:// atau https://');
  }
  const subtitleUrl = cleanUrl_(body.subtitle_url, 'Link subtitle');
  return {
    movie_title: String(body.movie_title || '').trim().slice(0, 100) || 'Tayangan Kustom',
    video_url: url,
    video_type: detectType_(url),
    poster: '',
    subtitle_url: subtitleUrl,
    subtitle_label: subtitleUrl ? (String(body.subtitle_label || '').trim().slice(0, 30) || 'Subtitle') : ''
  };
}

function detectType_(url) {
  return /(youtube\.com|youtu\.be)\//i.test(url) ? 'youtube' : 'mp4';
}

function actionCreateRoom_(user, body) {
  requireHostRole_(user);
  const media = resolveMedia_(body);
  const intros = introsJson_(resolveIntros_(body.intro_keys));
  const roomName = String(body.room_name || '').trim().slice(0, 60);
  if (!roomName) fail_('Nama room wajib diisi.');

  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const code = generateCode_(t.rows.map(r => String(r.room_code)));
    const row = Object.assign({
      room_code: code,
      room_id: 'RM-' + Utilities.getUuid().slice(0, 8),
      room_name: roomName,
      host_id: user.id,
      host_name: user.name,
      is_playing: false,
      current_time: 0,
      updated_at: Date.now(),
      control_mode: 'host',
      is_public: Boolean(body.is_public),
      rev: 1,
      status: 'active',
      created_at: Date.now(),
      intros
    }, media);
    t.append(row);
    addMember_(code, user, true);
    cachePut_('s:' + code, studioView_(row), 600);
    return { ok: true, studio: studioView_(row) };
  });
}

/** Semua perubahan state room hanya boleh dilakukan host pemilik room. */
function mutateStudio_(user, code, makeChanges) {
  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const row = findStudioRow_(t, code);
    if (!row || row.status !== 'active') fail_('Room sudah ditutup.', 'ROOM_CLOSED');
    if (row.host_id !== user.id) fail_('Hanya host yang bisa mengontrol pemutaran.', 'FORBIDDEN');

    const changes = makeChanges(row);
    changes.rev = (Number(row.rev) || 0) + 1;
    t.update(row, changes);
    const view = studioView_(row);
    cachePut_('s:' + code, view, 600);
    return { ok: true, studio: view, serverTime: Date.now() };
  });
}

function actionControl_(user, body) {
  const position = Math.max(0, Number(body.position) || 0);
  // `at` = waktu server (perkiraan klien host) saat tombol ditekan, agar timeline tidak mundur
  const now = Date.now();
  const at = Number(body.at);
  const base = at && Math.abs(now - at) < 15000 ? Math.min(at, now) : now;
  // Hitung mundur: pemutaran baru berjalan saat updated_at (di masa depan) tercapai
  const delay = Math.min(LIMITS.COUNTDOWN_MAX_S, Math.max(0, Number(body.countdown) || 0)) * 1000;
  return mutateStudio_(user, normalizeCode_(body.room_code), () => ({
    is_playing: body.is_playing === true,
    current_time: position,
    updated_at: delay ? Date.now() + delay : base
  }));
}

function actionChangeMedia_(user, body) {
  const media = resolveMedia_(body);
  const intros = introsJson_(resolveIntros_(body.intro_keys));
  return mutateStudio_(user, normalizeCode_(body.room_code), () => Object.assign({
    is_playing: false,
    current_time: 0,
    updated_at: Date.now(),
    intros
  }, media));
}

function actionCloseRoom_(user, body) {
  return mutateStudio_(user, normalizeCode_(body.room_code), () => ({
    status: 'closed',
    is_playing: false,
    updated_at: Date.now()
  }));
}

function actionKick_(user, body) {
  const code = normalizeCode_(body.room_code);
  const targetId = String(body.user_id || '');
  return withLock_(() => {
    const studio = findStudioRow_(table_(SHEET_NAMES.STUDIOS), code);
    if (!studio || studio.host_id !== user.id) fail_('Hanya host yang bisa mengeluarkan penonton.', 'FORBIDDEN');
    if (targetId === user.id) fail_('Host tidak bisa mengeluarkan dirinya sendiri.');

    const t = table_(SHEET_NAMES.MEMBERS);
    t.rows.filter(m => String(m.room_code) === code && m.user_id === targetId)
      .forEach(m => t.update(m, { kicked: true }));
    CacheService.getScriptCache().removeAll(['m:' + code, presenceKey_(code, targetId)]);
    return { ok: true };
  });
}

function actionLeaveRoom_(user, body) {
  CacheService.getScriptCache().remove(presenceKey_(normalizeCode_(body.room_code), user.id));
  return { ok: true };
}

// =========================================================================
// 6. SINKRONISASI (timeline room + timeline setiap penonton + chat)
// =========================================================================
function cleanPlayback_(raw, now) {
  raw = raw || {};
  const states = ['playing', 'paused', 'buffering', 'blocked', 'loading', 'ended', 'error'];
  const at = Number(raw.at);
  return {
    pos: Math.max(0, Number(raw.pos) || 0),
    state: states.indexOf(raw.state) !== -1 ? raw.state : 'loading',
    // `at` = waktu server (perkiraan klien) saat posisi diambil
    at: at && Math.abs(now - at) < 15000 ? at : now,
    seen: now
  };
}

function actionSync_(user, body) {
  const code = normalizeCode_(body.room_code);
  const found = requireMember_(user, code);
  const now = Date.now();

  // Heartbeat disimpan di cache (bukan sheet) supaya cepat dan hemat kuota
  cachePut_(presenceKey_(code, user.id), cleanPlayback_(body.playback, now), 30);

  const active = found.members.filter(m => !m.kicked);
  const presence = CacheService.getScriptCache()
    .getAll(active.map(m => presenceKey_(code, m.user_id)));

  const members = [];
  active.forEach(m => {
    const raw = presence[presenceKey_(code, m.user_id)];
    if (!raw) return;
    const p = JSON.parse(raw);
    if (now - p.seen > LIMITS.ONLINE_MS) return;
    members.push({
      user_id: m.user_id,
      name: m.name,
      avatar: m.avatar,
      is_host: m.user_id === found.studio.host_id,
      playback: { pos: p.pos, state: p.state, at: p.at }
    });
  });

  const since = Number(body.since) || 0;
  const chats = getChats_(code).filter(c => c.timestamp > since);

  const studio = getStudio_(code);
  return { ok: true, serverTime: Date.now(), studio, members, chats };
}

// =========================================================================
// 7. CHAT, STIKER, REAKSI, PERMINTAAN PENONTON
// =========================================================================
function chatView_(c) {
  return {
    timestamp: Number(c.timestamp),
    user_id: String(c.user_id),
    sender: String(c.sender),
    avatar: String(c.avatar),
    type: String(c.type),
    message: String(c.message)
  };
}

function getChats_(code) {
  return cached_('c:' + code, 600, () => table_(SHEET_NAMES.CHATS).rows
    .filter(c => String(c.room_code) === code)
    .slice(-LIMITS.CHAT_KEEP)
    .map(chatView_));
}

function actionSendChat_(user, body) {
  const code = normalizeCode_(body.room_code);
  requireMember_(user, code);

  const type = String(body.type || 'chat');
  let message = String(body.message || '').trim();

  if (type === 'chat') {
    message = message.slice(0, LIMITS.CHAT_MAX_CHARS);
    if (!message) fail_('Pesan kosong.');
  } else if (type === 'sticker') {
    if (!stickers_().some(s => s.id === message)) fail_('Stiker tidak tersedia.');
  } else if (type === 'reaction') {
    if (REACTIONS.indexOf(message) === -1) fail_('Reaksi tidak dikenal.');
  } else if (type === 'request') {
    if (!Object.prototype.hasOwnProperty.call(REQUESTS, message)) fail_('Permintaan tidak dikenal.');
  } else {
    fail_('Jenis pesan tidak dikenal.');
  }

  const cache = CacheService.getScriptCache();
  if (cache.get('flood:' + user.id)) fail_('Terlalu cepat. Tunggu sebentar.', 'SLOW_DOWN');
  cache.put('flood:' + user.id, '1', 1);

  const history = getChats_(code);

  return withLock_(() => {
    const list = cacheGet_('c:' + code) || history;
    const last = list.length ? list[list.length - 1].timestamp : 0;
    const chat = {
      // Selalu naik supaya tidak ada pesan terlewat oleh kursor `since`
      timestamp: Math.max(Date.now(), last + 1),
      room_code: code,
      user_id: user.id,
      sender: user.name,
      avatar: user.avatar,
      type,
      message
    };
    const t = table_(SHEET_NAMES.CHATS);
    t.append(chat);
    if (t.rows.length + 1 > LIMITS.CHAT_MAX_ROWS) t.sheet.deleteRows(2, 200);

    cachePut_('c:' + code, list.concat(chatView_(chat)).slice(-LIMITS.CHAT_KEEP), 600);
    return { ok: true, timestamp: chat.timestamp };
  });
}

// =========================================================================
// 8. PROFIL (semua user)
// =========================================================================
function actionUpdateProfile_(user, body) {
  const name = String(body.display_name || '').trim().slice(0, 30);
  if (!name) fail_('Nama tampilan wajib diisi.');
  const avatar = body.avatar === undefined ? user.avatar : String(body.avatar);
  if (AVATARS.indexOf(avatar) === -1) fail_('Emoticon tidak tersedia. Pilih dari daftar.');

  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    const row = t.rows.filter(r => r.user_id === user.id)[0];
    if (!row) fail_('Akun tidak ditemukan.', 'UNAUTHORIZED');
    t.update(row, { display_name: name, avatar });
    const updated = publicUser_(row);
    cachePut_('t:' + body.token, { user: updated, expires: Number(row.token_expires) }, 300);

    // Samakan nama/avatar di semua room yang pernah diikuti, dan nama host di room miliknya
    const touched = {};
    const members = table_(SHEET_NAMES.MEMBERS);
    members.rows.filter(m => m.user_id === user.id).forEach(m => {
      members.update(m, { name, avatar });
      touched[String(m.room_code)] = true;
    });
    const studios = table_(SHEET_NAMES.STUDIOS);
    studios.rows.filter(s => s.host_id === user.id && s.host_name !== name).forEach(s => {
      studios.update(s, { host_name: name });
      touched[String(s.room_code)] = true;
    });
    const keys = [];
    Object.keys(touched).forEach(code => keys.push('m:' + code, 's:' + code));
    if (keys.length) CacheService.getScriptCache().removeAll(keys);
    return { ok: true, user: updated };
  });
}

function actionChangePassword_(user, body) {
  const oldPassword = String(body.old_password || '');
  const newPassword = String(body.new_password || '');
  if (newPassword.length < 6) fail_('Password baru minimal 6 karakter.');
  guardAttempts_('pw:' + user.id, 8);

  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    const row = t.rows.filter(r => r.user_id === user.id)[0];
    if (!row) fail_('Akun tidak ditemukan.', 'UNAUTHORIZED');
    if (hashPassword(oldPassword, row.salt) !== row.password_hash) {
      countAttempt_('pw:' + user.id);
      fail_('Password lama salah.');
    }
    const salt = Utilities.getUuid();
    t.update(row, { salt, password_hash: hashPassword(newPassword, salt) });
    return { ok: true };
  });
}

// =========================================================================
// 9. DASHBOARD HOST: ROOM & PESERTA
// =========================================================================
function actionHostRooms_(user) {
  requireHostRole_(user, 'membuka dashboard');
  const studios = table_(SHEET_NAMES.STUDIOS).rows
    .filter(s => s.room_id && s.host_id === user.id)
    .slice(-30).reverse();
  if (!studios.length) return { ok: true, rooms: [] };

  const memberRows = table_(SHEET_NAMES.MEMBERS).rows;
  const cache = CacheService.getScriptCache();
  const now = Date.now();

  const rooms = studios.map(s => {
    const code = String(s.room_code);
    const mine = memberRows.filter(m => String(m.room_code) === code).slice(0, 100);
    const presence = mine.length ? cache.getAll(mine.map(m => presenceKey_(code, m.user_id))) : {};
    return {
      room_id: String(s.room_id),
      room_code: code,
      room_name: String(s.room_name),
      movie_title: String(s.movie_title),
      poster: String(s.poster || ''),
      status: s.status === 'active' ? 'active' : 'closed',
      is_public: isTrue_(s.is_public),
      created_at: Number(s.created_at) || 0,
      members: mine.map(m => {
        const raw = presence[presenceKey_(code, m.user_id)];
        let online = false;
        if (raw) {
          try { online = now - JSON.parse(raw).seen <= LIMITS.ONLINE_MS; } catch (err) { online = false; }
        }
        return {
          user_id: String(m.user_id),
          name: String(m.name),
          avatar: String(m.avatar),
          is_host: m.user_id === s.host_id,
          kicked: isTrue_(m.kicked),
          online: online && !isTrue_(m.kicked)
        };
      })
    };
  });
  return { ok: true, rooms };
}

/** Mengaktifkan/menonaktifkan room dan mengatur tampil-tidaknya di daftar room. */
function actionRoomUpdate_(user, body) {
  requireHostRole_(user, 'mengelola room');
  const code = normalizeCode_(body.room_code);
  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const row = findStudioRow_(t, code);
    if (!row || row.host_id !== user.id) fail_('Room tidak ditemukan.', 'FORBIDDEN');

    const changes = {};
    if (typeof body.active === 'boolean') {
      changes.status = body.active ? 'active' : 'closed';
      changes.is_playing = false;
      changes.updated_at = Date.now();
    }
    if (typeof body.is_public === 'boolean') changes.is_public = body.is_public;
    if (!Object.keys(changes).length) fail_('Tidak ada perubahan.');

    changes.rev = (Number(row.rev) || 0) + 1;
    t.update(row, changes);
    cachePut_('s:' + code, studioView_(row), 600);
    return { ok: true };
  });
}

/** Kelola peserta: kick (keluarkan), allow (izinkan lagi), remove (hapus dari daftar; boleh gabung ulang dengan kode). */
function actionMemberAdmin_(user, body) {
  requireHostRole_(user, 'mengelola peserta');
  const code = normalizeCode_(body.room_code);
  const targetId = String(body.user_id || '');
  const op = String(body.op || '');
  if (['kick', 'allow', 'remove'].indexOf(op) === -1) fail_('Aksi peserta tidak dikenal.');

  return withLock_(() => {
    const studio = findStudioRow_(table_(SHEET_NAMES.STUDIOS), code);
    if (!studio || studio.host_id !== user.id) fail_('Room tidak ditemukan.', 'FORBIDDEN');
    if (targetId === user.id) fail_('Host tidak bisa mengubah dirinya sendiri.');

    const t = table_(SHEET_NAMES.MEMBERS);
    const rows = t.rows.filter(m => String(m.room_code) === code && m.user_id === targetId);
    if (!rows.length) fail_('Peserta tidak ditemukan.');
    if (op === 'remove') {
      rows.sort((a, b) => b._row - a._row).forEach(m => t.sheet.deleteRow(m._row));
    } else {
      rows.forEach(m => t.update(m, { kicked: op === 'kick' }));
    }
    CacheService.getScriptCache().removeAll(['m:' + code, presenceKey_(code, targetId)]);
    return { ok: true };
  });
}

// =========================================================================
// 10. DASHBOARD HOST: KATALOG
// =========================================================================
function actionCatalogAdmin_(user) {
  requireHostRole_(user, 'mengelola katalog');
  const movies = table_(SHEET_NAMES.CATALOG).rows.filter(r => r.id).map(r => {
    const view = movieView_(r);
    view.active = isTrue_(r.active);
    return view;
  });
  return { ok: true, movies };
}

function optionalNumber_(value, label, min, max, integer) {
  if (value === '' || value === null || value === undefined) return '';
  const n = Number(value);
  if (!isFinite(n) || n < min || n > max || (integer && Math.floor(n) !== n)) {
    fail_(label + ' harus angka ' + (integer ? 'bulat ' : '') + min + '-' + max + '.');
  }
  return n;
}

function actionCatalogSave_(user, body) {
  requireHostRole_(user, 'mengelola katalog');
  const title = String(body.title || '').trim().slice(0, 100);
  if (!title) fail_('Judul film wajib diisi.');
  const duration = String(body.duration || '').trim();
  if (duration && !/^(\d{1,2}:)?\d{1,2}:\d{2}$/.test(duration)) fail_('Durasi pakai format mm:ss, mis. 12:14.');
  const videoUrl = cleanUrl_(body.video_url, 'Link video', { required: true });
  const subtitleUrl = cleanUrl_(body.subtitle_url, 'Link subtitle');
  const videoType = String(body.video_type || '');

  const data = {
    title,
    category: String(body.category || '').trim().slice(0, 40) || 'Film',
    description: String(body.description || '').trim().slice(0, 600),
    imdb_score: optionalNumber_(body.imdb_score, 'Skor IMDb', 0, 10, false),
    year: optionalNumber_(body.year, 'Tahun', 1888, 2100, true),
    duration,
    poster: cleanUrl_(body.poster, 'Link poster', { local: true }),
    backdrop: cleanUrl_(body.backdrop, 'Link backdrop', { local: true }),
    video_url: videoUrl,
    video_type: videoType === 'youtube' || videoType === 'mp4' ? videoType : detectType_(videoUrl),
    subtitle_url: subtitleUrl,
    subtitle_label: subtitleUrl ? (String(body.subtitle_label || '').trim().slice(0, 30) || 'Indonesia') : '',
    active: body.active === true,
    featured: body.featured === true
  };

  return withLock_(() => {
    const t = table_(SHEET_NAMES.CATALOG);
    const id = String(body.id || '');
    let savedId = id;
    if (id) {
      const row = t.rows.filter(r => String(r.id) === id)[0];
      if (!row) fail_('Film tidak ditemukan. Mungkin sudah dihapus.');
      t.update(row, data);
    } else {
      savedId = 'MOV-' + Utilities.getUuid().slice(0, 6).toUpperCase();
      t.append(Object.assign({ id: savedId }, data));
    }
    CacheService.getScriptCache().remove('catalog');
    return { ok: true, id: savedId };
  });
}

function actionCatalogDelete_(user, body) {
  requireHostRole_(user, 'mengelola katalog');
  const id = String(body.id || '');
  return withLock_(() => {
    const t = table_(SHEET_NAMES.CATALOG);
    const row = t.rows.filter(r => String(r.id) === id)[0];
    if (!row) fail_('Film tidak ditemukan.');
    t.sheet.deleteRow(row._row);
    CacheService.getScriptCache().remove('catalog');
    return { ok: true };
  });
}

// =========================================================================
// 11. DASHBOARD HOST: STIKER (PNG / JPG / GIF)
// =========================================================================
function stickerFolder_() {
  const found = DriveApp.getFoldersByName(STICKER_FOLDER);
  return found.hasNext() ? found.next() : DriveApp.createFolder(STICKER_FOLDER);
}

/** Menyimpan gambar unggahan ke Google Drive (folder khusus, link publik hanya-lihat). */
function storeStickerUpload_(upload) {
  const extByMime = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif' };
  const mime = String(upload.mime || '').toLowerCase();
  const ext = extByMime[mime];
  if (!ext) fail_('Format stiker harus PNG, JPG, atau GIF.');

  let bytes;
  try {
    bytes = Utilities.base64Decode(String(upload.data || ''));
  } catch (err) {
    fail_('Data gambar rusak. Coba pilih file lagi.');
  }
  if (!bytes.length || bytes.length > LIMITS.STICKER_MAX_BYTES) fail_('Ukuran stiker maksimal 300 KB.');

  // Periksa isi file, bukan hanya nama/tipe yang dikirim browser
  const b = i => bytes[i] & 0xFF;
  const magic = {
    png: b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47,
    jpg: b(0) === 0xFF && b(1) === 0xD8 && b(2) === 0xFF,
    gif: b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38
  };
  if (!magic[ext]) fail_('Isi file tidak cocok dengan formatnya. Gunakan gambar PNG, JPG, atau GIF asli.');

  const name = 'stk-' + Utilities.getUuid().slice(0, 8) + '.' + ext;
  const file = stickerFolder_().createFile(Utilities.newBlob(bytes, mime, name));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://lh3.googleusercontent.com/d/' + file.getId();
}

/** Hanya membuang file yang memang dibuat lewat dashboard (ada di folder stiker). */
function trashStickerFile_(fileRef) {
  const m = String(fileRef || '').match(/^https:\/\/lh3\.googleusercontent\.com\/d\/([\w-]+)$/);
  if (!m) return;
  try {
    const file = DriveApp.getFileById(m[1]);
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getName() === STICKER_FOLDER) {
        file.setTrashed(true);
        return;
      }
    }
  } catch (err) {
    console.error('trashStickerFile_', err && err.message);
  }
}

/** Nama file di assets/stickers atau link https gambar; ekstensi (bila ada) harus gambar. */
function cleanStickerFile_(value) {
  const file = String(value || '').trim();
  if (/^https:\/\/\S+$/i.test(file) && file.length <= 600) {
    const path = file.replace(/^https:\/\/[^\/]+/i, '').split(/[?#]/)[0];
    const ext = (path.match(/\.([A-Za-z0-9]{2,5})$/) || [])[1];
    if (ext && STICKER_EXT.indexOf(ext.toLowerCase()) === -1) fail_('Link stiker harus gambar PNG, JPG, atau GIF.');
    return file;
  }
  if (/^[\w\- ]+\.(png|jpe?g|gif|webp|svg)$/i.test(file)) return file;
  fail_('Isi link gambar https:// atau nama file PNG/JPG/GIF di folder assets/stickers.');
}

function actionStickerAdmin_(user) {
  requireHostRole_(user, 'mengelola stiker');
  const stickers = table_(SHEET_NAMES.STICKERS).rows.filter(r => r.sticker_id).map(r => ({
    id: String(r.sticker_id), name: String(r.name), file: String(r.file), active: isTrue_(r.active)
  }));
  return { ok: true, stickers };
}

function actionStickerSave_(user, body) {
  requireHostRole_(user, 'mengelola stiker');
  const name = String(body.name || '').trim().slice(0, 30);
  if (!name) fail_('Nama stiker wajib diisi.');
  const id = String(body.id || '');
  const hasNewFile = Boolean(body.upload) || Boolean(String(body.file || '').trim());
  if (!id && !hasNewFile) fail_('Pilih gambar atau isi link gambar.');

  let file = '';
  if (body.upload) file = storeStickerUpload_(body.upload);
  else if (String(body.file || '').trim()) file = cleanStickerFile_(body.file);

  let replaced = '';
  const result = withLock_(() => {
    const t = table_(SHEET_NAMES.STICKERS);
    const data = { name, active: body.active === true };
    if (id) {
      const row = t.rows.filter(r => String(r.sticker_id) === id)[0];
      if (!row) fail_('Stiker tidak ditemukan. Mungkin sudah dihapus.');
      if (file && file !== String(row.file)) {
        replaced = String(row.file);
        data.file = file;
      }
      t.update(row, data);
      CacheService.getScriptCache().remove('stickers');
      return { ok: true, id };
    }
    // ID acak supaya ID stiker yang sudah dihapus tidak pernah dipakai ulang untuk gambar lain
    const newId = 'STK-' + Utilities.getUuid().slice(0, 6).toUpperCase();
    t.append(Object.assign({ sticker_id: newId, file }, data));
    CacheService.getScriptCache().remove('stickers');
    return { ok: true, id: newId };
  });
  if (replaced) trashStickerFile_(replaced);
  return result;
}

function actionStickerDelete_(user, body) {
  requireHostRole_(user, 'mengelola stiker');
  const id = String(body.id || '');
  let removed = '';
  withLock_(() => {
    const t = table_(SHEET_NAMES.STICKERS);
    const row = t.rows.filter(r => String(r.sticker_id) === id)[0];
    if (!row) fail_('Stiker tidak ditemukan.');
    removed = String(row.file);
    t.sheet.deleteRow(row._row);
    CacheService.getScriptCache().remove('stickers');
  });
  trashStickerFile_(removed);
  return { ok: true };
}

// =========================================================================
// 12. INTRO (menunggu penonton / rating film / Dolby Atmos)
// =========================================================================
function actionIntros_(user) {
  requireHostRole_(user, 'mengatur intro');
  const rows = table_(SHEET_NAMES.INTROS).rows;
  const intros = INTRO_KEYS.map(key => {
    const row = rows.filter(r => r.intro_key === key)[0] || {};
    const url = String(row.url || '');
    return {
      key,
      name: String(row.name || INTRO_DEFAULTS[key].name),
      url,
      duration: Number(row.duration) || INTRO_DEFAULTS[key].duration,
      configured: Boolean(url)
    };
  });
  return { ok: true, intros };
}

function actionIntroSave_(user, body) {
  requireHostRole_(user, 'mengatur intro');
  const key = String(body.intro_key || '');
  if (INTRO_KEYS.indexOf(key) === -1) fail_('Intro tidak dikenal.');
  const url = cleanUrl_(body.url, 'Link intro');
  const duration = Number(body.duration);
  if (!isFinite(duration) || duration < 1 || duration > 3600) fail_('Durasi intro 1 detik sampai 60 menit.');

  return withLock_(() => {
    const t = table_(SHEET_NAMES.INTROS);
    const row = t.rows.filter(r => r.intro_key === key)[0];
    const data = { url, duration: Math.round(duration * 10) / 10 };
    if (row) t.update(row, data);
    else t.append(Object.assign({ intro_key: key, name: INTRO_DEFAULTS[key].name }, data));
    return { ok: true };
  });
}

/** Mengubah daftar intro sebelum film dimulai (posisi masih 0 dan belum diputar). */
function actionSetIntros_(user, body) {
  const intros = introsJson_(resolveIntros_(body.intro_keys));
  return mutateStudio_(user, normalizeCode_(body.room_code), row => {
    if (isTrue_(row.is_playing) || Number(row.current_time) > 0.5) {
      fail_('Intro hanya bisa diubah sebelum film dimulai. Ganti tayangan untuk mengulang dari awal.');
    }
    return { intros };
  });
}

// =========================================================================
// 13. ROUTER
// =========================================================================
function doGet() {
  return jsonResponse({ ok: true, service: 'NobarStudio API' });
}

function doPost(e) {
  const receivedAt = Date.now();
  try {
    const body = JSON.parse(e.postData.contents);

    // Jika PROXY_SECRET diisi, hanya server proxy yang boleh memanggil API ini
    const secret = PropertiesService.getScriptProperties().getProperty('PROXY_SECRET');
    if (secret && body.proxy_secret !== secret) {
      return jsonResponse({ ok: false, code: 'BAD_PROXY', error: 'PROXY_SECRET tidak cocok.' });
    }

    const publicActions = { register: actionRegister_, login: actionLogin_, logout: actionLogout_ };
    const userActions = {
      me: user => ({ ok: true, user }),
      home: actionHome_,
      stickers: () => ({ ok: true, stickers: stickers_() }),
      join_room: actionJoinRoom_,
      create_room: actionCreateRoom_,
      sync: actionSync_,
      control: actionControl_,
      change_media: actionChangeMedia_,
      close_room: actionCloseRoom_,
      kick: actionKick_,
      leave_room: actionLeaveRoom_,
      send_chat: actionSendChat_,
      update_profile: actionUpdateProfile_,
      change_password: actionChangePassword_,
      host_rooms: actionHostRooms_,
      room_update: actionRoomUpdate_,
      member_admin: actionMemberAdmin_,
      catalog_admin: actionCatalogAdmin_,
      catalog_save: actionCatalogSave_,
      catalog_delete: actionCatalogDelete_,
      sticker_admin: actionStickerAdmin_,
      sticker_save: actionStickerSave_,
      sticker_delete: actionStickerDelete_,
      intros: actionIntros_,
      intro_save: actionIntroSave_,
      set_intros: actionSetIntros_
    };

    const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
    if (has(publicActions, body.action)) return jsonResponse(publicActions[body.action](body));
    if (has(userActions, body.action)) {
      const user = requireUser_(body.token);
      const result = userActions[body.action](user, body);
      // Dipakai klien untuk menyamakan jam (metode 4 timestamp seperti NTP)
      if (body.action === 'sync') result.receivedAt = receivedAt;
      return jsonResponse(result);
    }
    return jsonResponse({ ok: false, error: 'Aksi tidak dikenali.' });
  } catch (err) {
    if (!err.expose) console.error(err && err.stack ? err.stack : err);
    return jsonResponse({
      ok: false,
      code: err.code,
      error: err.expose ? err.message : 'Terjadi kesalahan di server. Cek log Apps Script.'
    });
  }
}
