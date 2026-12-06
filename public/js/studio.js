// Ruang nonton: polling server, menyamakan pemutar, dan kontrol khusus host.
import { api } from './api.js';
import { fillMovieSelect } from './catalog.js';
import { chatCursor, receiveChats, startChat, stopChat } from './chat.js';
import { introTotal, loadIntroOptions, pickedIntros, renderIntroPicks, segmentAt } from './intro.js';
import { renderMembers, resetMembers } from './members.js';
import { createPlayer } from './player.js';
import { createSubtitles } from './subtitle.js';
import { addClockSample, countdownLeft, resetClock, roomPosition, serverNow } from './timeline.js';
import { $, copyText, formatTime, store, toast } from './utils.js';

const POLL_MS = 2500;
const TICK_MS = 500;
const HARD_DRIFT = 1.5;  // selisih (detik) yang membuat pemutar melompat
const SOFT_DRIFT = 0.3;  // selisih kecil dikejar dengan mengubah kecepatan
const SEEK_COOLDOWN = 3000;
const ROOM_KEY = 'nobar_room';
const PREF_KEY = 'nobar_player';

let player = null;
let subtitles = null;
let onExit = () => {};
let room = null; // seluruh state sesi nonton yang sedang aktif

export const savedRoomCode = () => store.get(ROOM_KEY, 'sessionStorage');
export const forgetRoom = () => store.set(ROOM_KEY, null, 'sessionStorage');

export function initStudio(options) {
  onExit = options.onExit;
  player = createPlayer($('stage'), $('videoMount'));
  subtitles = createSubtitles($('subtitleBox'));

  $('btnLeave').addEventListener('click', () => leaveStudio());
  $('codeBadge').addEventListener('click', () => copyText(room.studio.room_code, 'Kode room disalin.'));
  $('btnInvite').addEventListener('click', () => {
    const link = `${location.origin}${location.pathname}?join=${room.studio.room_code}`;
    copyText(link, 'Link undangan disalin.');
  });
  $('btnCloseRoom').addEventListener('click', closeRoom);

  $('btnPlay').addEventListener('click', togglePlay);
  $('btnBack').addEventListener('click', () => skip(-10));
  $('btnForward').addEventListener('click', () => skip(10));
  $('btnCountdown').addEventListener('click', () => command(true, currentTarget(), 5));
  $('btnSkipIntro').addEventListener('click', () => command(room.studio.is_playing, introTotal(room.studio)));
  $('btnApplyIntros').addEventListener('click', applyIntros);
  $('seekSlider').addEventListener('input', () => {
    room.scrubbing = true;
    paintProgress(sliderMovieTime());
  });
  $('seekSlider').addEventListener('change', () => {
    room.scrubbing = false;
    command(room.studio.is_playing, sliderSeconds());
  });

  $('btnResync').addEventListener('click', () => {
    room.lastSeek = 0;
    follow(true);
    poll();
    toast('Posisi disamakan dengan timeline room.');
  });
  $('unlockOverlay').addEventListener('click', unlock);
  $('mediaSelect').addEventListener('change', updateMediaInputs);
  $('mediaForm').addEventListener('submit', changeMedia);

  initViewControls();
  initSubtitleControls();
  document.addEventListener('keydown', handleKey);

  // Tombol media di keyboard/headset tidak boleh mengontrol film
  if ('mediaSession' in navigator) {
    for (const action of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto']) {
      try { navigator.mediaSession.setActionHandler(action, () => {}); } catch { /* tidak didukung */ }
    }
  }
}

/* ---------- Masuk & keluar ---------- */
export function enterStudio(studio, user) {
  resetClock();
  const isHost = studio.host_id === user.id;
  room = {
    user, isHost, studio,
    members: [], lastSeek: 0, pending: 0, queue: Promise.resolve(),
    polling: false, pollAgain: false, pollTimer: null, scrubbing: false,
    seg: null, movieDuration: 0, subUrl: undefined, subLabel: ''
  };
  store.set(ROOM_KEY, studio.room_code, 'sessionStorage');

  $('studioView').hidden = false;
  $('studioView').classList.toggle('is-host', isHost);
  $('codeBadge').textContent = studio.room_code;
  setBadge('● Menghubungkan…', true);
  resetMembers();
  subtitles.clear();
  updateSubtitleUi();
  startChat({ code: studio.room_code, hostId: studio.host_id, userId: user.id, isHost, onSent: poll });

  if (isHost) {
    const session = room;
    fillMovieSelect($('mediaSelect'));
    updateMediaInputs();
    loadIntroOptions().then(() => {
      if (room === session) renderIntroPicks($('mediaIntros'), session.studio.intros.map(i => i.key));
    });
  }
  applyStudio(studio);
  room.tickTimer = setInterval(tick, TICK_MS);
  poll();
}

export function leaveStudio({ notify = true, message = '' } = {}) {
  if (!room) return;
  const { studio, user } = room;
  clearTimeout(room.pollTimer);
  clearInterval(room.tickTimer);
  room = null;
  if (notify) api('leave_room', { room_code: studio.room_code }).catch(() => {});
  forgetRoom();
  stopChat();
  player.unload();
  subtitles.clear();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('playerShell').classList.remove('pseudo-fullscreen', 'idle');
  $('studioView').hidden = true;
  if (message) toast(message, 'error');
  onExit(user);
}

/* ---------- Polling server ---------- */
function setBadge(text, warn = false) {
  $('syncBadge').textContent = text;
  $('syncBadge').classList.toggle('warn', warn);
}

async function poll() {
  if (!room) return;
  const session = room;
  if (session.polling) {
    session.pollAgain = true;
    return;
  }
  session.polling = true;
  clearTimeout(session.pollTimer);

  try {
    const sentAt = Date.now();
    const data = await api('sync', {
      room_code: session.studio.room_code,
      since: chatCursor(),
      playback: { pos: virtualTime(), state: player.state(), at: serverNow() }
    });
    if (room !== session) return;
    addClockSample(sentAt, data.receivedAt, data.serverTime, Date.now());
    if (!data.studio || data.studio.status !== 'active') {
      return leaveStudio({ notify: false, message: 'Room sudah ditutup oleh host.' });
    }
    applyStudio(data.studio);
    session.members = data.members;
    receiveChats(data.chats);
    setBadge('● Terhubung');
  } catch (err) {
    if (room !== session) return;
    if (['ROOM_CLOSED', 'KICKED', 'NOT_MEMBER'].includes(err.code)) {
      return leaveStudio({ notify: false, message: err.message });
    }
    setBadge('● Koneksi bermasalah', true);
  } finally {
    session.polling = false;
    // Jadwalkan berikutnya hanya setelah yang ini selesai agar request tidak menumpuk
    if (room === session) {
      const delay = session.pollAgain ? 0 : POLL_MS;
      session.pollAgain = false;
      session.pollTimer = setTimeout(poll, delay);
    }
  }
}

function applyStudio(studio) {
  // Abaikan data lama yang datang terlambat setelah host menekan tombol
  if (room.pending || studio.rev < room.studio.rev) return;
  const previous = room.studio;
  room.studio = studio;
  $('studioName').textContent = studio.room_name;
  $('studioMovie').textContent = `🎬 ${studio.movie_title} • Host: ${studio.host_name}`;
  if (studio.video_url !== previous.video_url) room.movieDuration = 0;
  if (studio.subtitle_url !== room.subUrl) loadSubtitle(studio);
  syncSegment();
}

function loadSubtitle(studio) {
  const session = room;
  room.subUrl = studio.subtitle_url;
  room.subLabel = studio.subtitle_label;
  subtitles.clear();
  updateSubtitleUi();
  if (!studio.subtitle_url) return;
  subtitles.loadUrl(studio.subtitle_url)
    .then(() => { if (room === session) updateSubtitleUi(); })
    .catch(err => { if (room === session) toast(`Subtitle gagal dimuat: ${err.message}`, 'error'); });
}

/* ---------- Menyamakan pemutar dengan timeline room ----------
 * Timeline room = [intro...][film]. `position` di server adalah posisi pada garis gabungan itu;
 * setiap segmen dimuat ke pemutar sesuai posisi, dengan waktu lokal = posisi - awal segmen. */
const movieDuration = () => room.movieDuration || 0;
const totalDuration = () => (movieDuration() ? introTotal(room.studio) + movieDuration() : 0);
const currentTarget = () => roomPosition(room.studio, totalDuration());

/** Memastikan pemutar memuat segmen yang sedang berlaku. */
function syncSegment() {
  const seg = segmentAt(room.studio, currentTarget());
  if (player.load(seg.url, seg.type, `${seg.index}|${seg.url}`)) room.lastSeek = 0;
  room.seg = seg;
  return seg;
}

/** Posisi pemutar pada garis gabungan (dikirim ke server sebagai posisi penonton). */
const virtualTime = () => (room.seg ? room.seg.start + player.time() : 0);

function seekTo(seconds) {
  player.seek(seconds);
  room.lastSeek = Date.now();
}

function follow(force = false) {
  if (!room) return;
  const seg = syncSegment();
  if (!player.ready()) return;
  const { studio } = room;
  const state = player.state();
  const duration = player.duration();
  const local = currentTarget() - seg.start;
  const drift = player.time() - local;
  const waiting = countdownLeft(studio) > 0;
  const finished = duration > 0 && local >= duration - (seg.kind === 'movie' ? 0.4 : 0.1);
  const canSeek = force || Date.now() - room.lastSeek > SEEK_COOLDOWN;

  if (!studio.is_playing || waiting || finished) {
    player.setRate(1);
    if (state === 'playing' || state === 'buffering') player.pause();
    if (canSeek && (force || Math.abs(drift) > 0.5)) seekTo(Math.max(0, local));
    return;
  }

  if (canSeek && (force || Math.abs(drift) > HARD_DRIFT) && (state !== 'buffering' || Math.abs(drift) > 6)) {
    seekTo(Math.max(0, local));
    player.setRate(1);
  } else if (Math.abs(drift) > SOFT_DRIFT && Math.abs(drift) <= HARD_DRIFT) {
    player.setRate(drift > 0 ? 0.95 : 1.05);
  } else {
    player.setRate(1);
  }
  if (state !== 'playing' && state !== 'blocked') player.play();
}

/** Bilah dan jam menunjukkan waktu di dalam film (intro tidak dihitung). */
function paintProgress(movieTime) {
  const duration = movieDuration();
  $('progressFill').style.width = `${duration ? Math.min(100, (movieTime / duration) * 100) : 0}%`;
  $('timeDisplay').textContent = `${formatTime(movieTime)} / ${formatTime(duration)}`;
}

function tick() {
  if (!room) return;
  follow();

  const { studio } = room;
  const seg = room.seg || segmentAt(studio, 0);
  const state = player.state();
  const target = currentTarget();
  const offset = introTotal(studio);
  const left = countdownLeft(studio);
  const inIntro = seg.kind === 'intro';

  // Durasi film baru diketahui setelah segmen film dimuat
  if (!inIntro && player.ready() && player.duration() > 0) room.movieDuration = player.duration();

  $('countdown').hidden = left <= 0;
  if (left > 0) $('countdown').textContent = String(Math.ceil(left));
  $('unlockOverlay').hidden = !(state === 'blocked' && studio.is_playing && left <= 0);

  $('introBadge').hidden = !inIntro;
  if (inIntro) {
    const remaining = Math.max(0, Math.ceil(seg.start + seg.length - target));
    $('introBadge').textContent = `🎞 Intro ${seg.index + 1}/${studio.intros.length}: ${seg.intro.name} • ${remaining} dtk`;
  }
  $('btnSkipIntro').hidden = !inIntro;

  const message = state === 'error'
    ? (inIntro ? `Intro "${seg.intro.name}" tidak bisa diputar. Periksa linknya di Dashboard.` : 'Video tidak bisa diputar. Periksa link atau format videonya.')
    : state === 'loading' ? 'Memuat video…'
    : !studio.is_playing ? (target < 1 ? 'Menunggu host memulai film…' : '⏸ Dijeda oleh host')
    : '';
  $('stageMessage').hidden = !message || (room.isHost && state === 'paused');
  $('stageMessage').textContent = message;

  const movieTime = Math.max(0, target - offset);
  if (!room.scrubbing) {
    paintProgress(movieTime);
    if (movieDuration()) $('seekSlider').value = String((movieTime / movieDuration()) * 1000);
  }
  $('btnPlay').textContent = studio.is_playing ? '⏸ Jeda' : '▶ Putar';
  $('roomClock').textContent = formatTime(movieTime);

  subtitles.update(!inIntro && player.ready() ? player.time() : -1);

  renderMembers(room.members, target, totalDuration(), {
    userId: room.user.id,
    isHost: room.isHost,
    selfPosition: virtualTime(),
    selfState: state,
    offset,
    movieDuration: movieDuration(),
    onKick: kick
  });
}

function unlock() {
  room.lastSeek = 0;
  seekTo(Math.max(0, currentTarget() - room.seg.start));
  Promise.resolve(player.play()).then(() => {
    // Cadangan: browser yang tetap menolak biasanya mengizinkan putar tanpa suara
    setTimeout(() => {
      if (room && player.state() === 'blocked') {
        setMuted(true);
        player.play();
        toast('Diputar tanpa suara. Tekan tombol 🔇 untuk menyalakan.');
      }
    }, 800);
  });
}

/* ---------- Kontrol host ---------- */
function command(isPlaying, position, countdown = 0) {
  if (!room?.isHost) return;
  const session = room;
  const at = serverNow();
  const safePosition = Math.max(0, Math.min(position, totalDuration() || position));

  // Terapkan langsung di layar host, lalu kirim ke server secara berurutan
  session.pending++;
  session.studio = { ...session.studio, is_playing: isPlaying, position: safePosition, updated_at: at + countdown * 1000 };
  session.lastSeek = 0;
  follow(true);

  session.queue = session.queue.then(async () => {
    try {
      const data = await api('control', {
        room_code: session.studio.room_code,
        is_playing: isPlaying, position: safePosition, countdown, at
      });
      session.pending--;
      if (room === session) applyStudio(data.studio);
    } catch (err) {
      session.pending--;
      toast(err.message, 'error');
      if (room === session) poll();
    }
  });
}

function togglePlay() {
  const { studio } = room;
  const duration = totalDuration();
  let position = currentTarget();
  // Memutar ulang dari awal (termasuk intro) jika film sudah selesai
  if (!studio.is_playing && duration && position >= duration - 0.5) position = 0;
  command(!studio.is_playing, position);
}

const skip = seconds => command(room.studio.is_playing, currentTarget() + seconds);
// Slider hanya mengatur posisi di dalam film; menggesernya otomatis melewati intro
const sliderMovieTime = () => (Number($('seekSlider').value) / 1000) * movieDuration();
const sliderSeconds = () => introTotal(room.studio) + sliderMovieTime();

function updateMediaInputs() {
  const manual = $('mediaSelect').value === '';
  $('mediaTitle').hidden = !manual;
  $('mediaUrl').hidden = !manual;
  $('mediaSub').hidden = !manual;
}

async function changeMedia(event) {
  event.preventDefault();
  const session = room;
  const button = event.submitter;
  button.disabled = true;
  try {
    const movieId = $('mediaSelect').value;
    const data = await api('change_media', {
      room_code: session.studio.room_code,
      movie_id: movieId,
      movie_title: $('mediaTitle').value.trim(),
      video_url: movieId ? '' : $('mediaUrl').value.trim(),
      subtitle_url: movieId ? '' : $('mediaSub').value.trim(),
      intro_keys: pickedIntros($('mediaIntros'))
    });
    if (room !== session) return;
    applyStudio(data.studio);
    $('mediaUrl').value = '';
    $('mediaTitle').value = '';
    $('mediaSub').value = '';
    toast('Tayangan diganti. Tekan putar saat penonton siap.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

async function applyIntros() {
  const session = room;
  const button = $('btnApplyIntros');
  button.disabled = true;
  try {
    const data = await api('set_intros', {
      room_code: session.studio.room_code,
      intro_keys: pickedIntros($('mediaIntros'))
    });
    if (room !== session) return;
    applyStudio(data.studio);
    toast(data.studio.intros.length ? 'Intro diperbarui.' : 'Intro dimatikan.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

async function kick(member) {
  if (!confirm(`Keluarkan ${member.name} dari room?`)) return;
  try {
    await api('kick', { room_code: room.studio.room_code, user_id: member.user_id });
    poll();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function closeRoom() {
  if (!confirm('Akhiri room ini untuk semua penonton?')) return;
  const session = room;
  try {
    await api('close_room', { room_code: session.studio.room_code });
    if (room === session) leaveStudio({ notify: false });
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------- Pengaturan tampilan lokal (berlaku di perangkat sendiri saja) ---------- */
const prefs = { volume: 1, aspect: 'fit', zoom: 125, subs: true, subSize: 'm', ...store.get(PREF_KEY) };

function setMuted(muted) {
  player.setMuted(muted);
  $('btnMute').textContent = muted ? '🔇' : '🔊';
}

function applyView() {
  $('aspectSelect').value = prefs.aspect;
  $('zoomSlider').value = String(prefs.zoom);
  $('zoomValue').textContent = `${prefs.zoom}%`;
  $('zoomControl').hidden = prefs.aspect !== 'zoom';
  player.setAspect(prefs.aspect, prefs.zoom / 100);
  store.set(PREF_KEY, prefs);
}

function initViewControls() {
  $('volumeSlider').value = String(prefs.volume);
  player.setVolume(prefs.volume);
  $('volumeSlider').addEventListener('input', e => {
    prefs.volume = Number(e.target.value);
    player.setVolume(prefs.volume);
    setMuted(false);
    store.set(PREF_KEY, prefs);
  });
  $('btnMute').addEventListener('click', () => setMuted(!player.isMuted()));
  $('aspectSelect').addEventListener('change', e => { prefs.aspect = e.target.value; applyView(); });
  $('zoomSlider').addEventListener('input', e => { prefs.zoom = Number(e.target.value); applyView(); });
  applyView();

  $('btnFullscreen').addEventListener('click', toggleFullscreen);

  // Sembunyikan kontrol saat layar penuh dan tidak ada aktivitas
  let idleTimer;
  const wake = () => {
    const shell = $('playerShell');
    shell.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      const full = document.fullscreenElement === shell || shell.classList.contains('pseudo-fullscreen');
      if (full && !shell.querySelector('.controls:focus-within')) shell.classList.add('idle');
    }, 3000);
  };
  for (const type of ['mousemove', 'pointerdown', 'keydown']) $('playerShell').addEventListener(type, wake);
  document.addEventListener('fullscreenchange', wake);
}

function toggleFullscreen() {
  const shell = $('playerShell');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (shell.classList.contains('pseudo-fullscreen')) shell.classList.remove('pseudo-fullscreen', 'idle');
  else if (shell.requestFullscreen) shell.requestFullscreen().catch(() => shell.classList.add('pseudo-fullscreen'));
  else shell.classList.add('pseudo-fullscreen'); // iPhone Safari
}

function handleKey(event) {
  if (!room || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest('input, select, textarea, dialog')) return;
  const key = event.key.toLowerCase();
  if (key === ' ' && event.target.closest('button')) return; // spasi tetap menekan tombol yang fokus
  if (key === 'f') toggleFullscreen();
  else if (key === 'm') setMuted(!player.isMuted());
  else if (room.isHost && (key === ' ' || key === 'k')) togglePlay();
  else if (room.isHost && key === 'arrowleft') skip(-10);
  else if (room.isHost && key === 'arrowright') skip(10);
  else return;
  event.preventDefault();
}

/* ---------- Subtitle (tombol CC, ukuran, dan berkas dari perangkat sendiri) ---------- */
function updateSubtitleUi() {
  const has = subtitles.count() > 0;
  const button = $('btnSubtitle');
  button.disabled = !has;
  button.classList.toggle('active', has && prefs.subs);
  button.setAttribute('aria-pressed', String(has && prefs.subs));
  const label = room?.subLabel ? ` (${room.subLabel})` : '';
  button.title = has ? `${prefs.subs ? 'Matikan' : 'Nyalakan'} subtitle${label}` : 'Film ini belum punya subtitle';
  $('subtitleSize').disabled = !has;
}

function initSubtitleControls() {
  $('subtitleSize').value = prefs.subSize;
  subtitles.setSize(prefs.subSize);
  subtitles.setEnabled(prefs.subs);

  $('btnSubtitle').addEventListener('click', () => {
    prefs.subs = !prefs.subs;
    subtitles.setEnabled(prefs.subs);
    store.set(PREF_KEY, prefs);
    updateSubtitleUi();
  });
  $('subtitleSize').addEventListener('change', e => {
    prefs.subSize = e.target.value;
    subtitles.setSize(prefs.subSize);
    store.set(PREF_KEY, prefs);
  });
  $('btnSubtitleFile').addEventListener('click', () => $('subtitleFile').click());
  $('subtitleFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) return toast('Berkas subtitle maksimal 1 MB.', 'error');
    try {
      subtitles.loadText(await file.text());
      if (room) room.subLabel = file.name;
      prefs.subs = true;
      subtitles.setEnabled(true);
      updateSubtitleUi();
      toast('Subtitle dari perangkat Anda dipasang (hanya untuk Anda).');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
