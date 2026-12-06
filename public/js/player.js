// Pemutar terpadu untuk video HTML5 (MP4/WebM/MOV), HLS (.m3u8), dan YouTube, tanpa kontrol bawaan.
import { el } from './utils.js';

const YT_RATIO = 16 / 9;
const HLS_SRC = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
let youTubeApi = null;
let hlsApi = null;

function loadYouTubeApi() {
  if (!youTubeApi) {
    youTubeApi = new Promise((resolve, reject) => {
      if (window.YT?.Player) return resolve(window.YT);
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      const script = el('script', { src: 'https://www.youtube.com/iframe_api' });
      script.onerror = () => {
        youTubeApi = null;
        script.remove();
        reject(new Error('YouTube API gagal dimuat'));
      };
      document.head.append(script);
    });
  }
  return youTubeApi;
}

function loadHls() {
  if (!hlsApi) {
    hlsApi = new Promise((resolve, reject) => {
      if (window.Hls) return resolve(window.Hls);
      const script = el('script', { src: HLS_SRC });
      script.onload = () => resolve(window.Hls);
      script.onerror = () => {
        hlsApi = null;
        script.remove();
        reject(new Error('hls.js gagal dimuat'));
      };
      document.head.append(script);
    });
  }
  return hlsApi;
}

const isHls = url => /\.m3u8(\?|#|$)/i.test(url);

export function youTubeId(url) {
  const match = url.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return match ? match[1] : '';
}

function createFileBackend(url, mount, notify) {
  const video = el('video', { playsinline: '', preload: 'auto', disablepictureinpicture: '', disableremoteplayback: '' });
  let blocked = false;
  let failed = false;
  let hls = null;
  let destroyed = false;
  let recoveries = 0;

  video.addEventListener('loadedmetadata', notify);
  video.addEventListener('error', () => { failed = true; });
  mount.append(video);

  // Chrome/Firefox/Edge tidak bisa memutar .m3u8 secara native (hanya Safari), jadi pakai hls.js
  if (isHls(url) && !video.canPlayType('application/vnd.apple.mpegurl')) {
    loadHls().then(Hls => {
      if (destroyed) return;
      if (!Hls.isSupported()) { failed = true; return; }
      hls = new Hls();
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) return;
        console.error('HLS error:', data.type, data.details);
        if (recoveries++ < 2) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) return hls.startLoad();
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) return hls.recoverMediaError();
        }
        failed = true;
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    }).catch(() => { failed = true; });
  } else {
    video.src = url; // MP4/WebM/MOV, atau HLS native di Safari
  }

  return {
    element: video,
    ratio: () => (video.videoWidth ? video.videoWidth / video.videoHeight : YT_RATIO),
    ready: () => video.readyState >= 1,
    time: () => video.currentTime || 0,
    duration: () => (Number.isFinite(video.duration) ? video.duration : 0),
    state() {
      if (failed) return 'error';
      if (video.readyState < 1) return 'loading';
      if (video.ended) return 'ended';
      if (blocked) return 'blocked';
      if (video.paused) return 'paused';
      return video.readyState < 3 ? 'buffering' : 'playing';
    },
    play() {
      return video.play().then(() => { blocked = false; }).catch(err => {
        if (err.name === 'NotAllowedError') blocked = true;
      });
    },
    pause: () => video.pause(),
    seek: seconds => { video.currentTime = seconds; },
    // Mengubah kecepatan sedikit agar selisih kecil terkejar tanpa lompatan
    setRate: rate => { if (video.playbackRate !== rate) video.playbackRate = rate; },
    setVolume: value => { video.volume = value; },
    setMuted: muted => { video.muted = muted; },
    destroy() {
      destroyed = true;
      hls?.destroy();
      hls = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
  };
}

function createYouTubeBackend(url, mount, notify) {
  const wrapper = el('div', {});
  const target = el('div', {});
  wrapper.append(target);
  mount.append(wrapper);

  let yt = null;
  let ready = false;
  let failed = false;
  let destroyed = false;
  let playRequestedAt = 0;
  let audio = { volume: 1, muted: false };

  const applyAudio = () => {
    yt.setVolume(audio.volume * 100);
    if (audio.muted) yt.mute(); else yt.unMute();
  };

  const videoId = youTubeId(url);
  if (!videoId) failed = true;
  else loadYouTubeApi().then(YT => {
    if (destroyed) return;
    yt = new YT.Player(target, {
      videoId,
      width: '100%',
      height: '100%',
      playerVars: { controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3 },
      events: {
        onReady: () => {
          ready = true;
          yt.getIframe().setAttribute('tabindex', '-1');
          applyAudio();
          notify();
        },
        onError: () => { failed = true; }
      }
    });
  }).catch(() => { failed = true; });

  const rawState = () => yt.getPlayerState();

  return {
    element: wrapper,
    ratio: () => YT_RATIO,
    ready: () => ready,
    time: () => (ready ? yt.getCurrentTime() || 0 : 0),
    duration: () => (ready ? yt.getDuration() || 0 : 0),
    state() {
      if (failed) return 'error';
      if (!ready) return 'loading';
      const state = rawState();
      if (state === 1) { playRequestedAt = 0; return 'playing'; }
      if (state === 0) return 'ended';
      // Diminta putar tetapi tidak jalan: kemungkinan autoplay diblokir browser
      if (playRequestedAt && state !== 3 && Date.now() - playRequestedAt > 2500) return 'blocked';
      return state === 3 ? 'buffering' : 'paused';
    },
    play() {
      if (!ready) return;
      if (!playRequestedAt) playRequestedAt = Date.now();
      yt.playVideo();
    },
    pause() {
      playRequestedAt = 0;
      if (ready && [1, 3].includes(rawState())) yt.pauseVideo();
    },
    seek: seconds => {
      if (!ready) return;
      const wasIdle = [-1, 5].includes(rawState());
      yt.seekTo(seconds, true);
      // seekTo pada video yang belum pernah diputar otomatis memulai pemutaran
      if (wasIdle && !playRequestedAt) yt.pauseVideo();
    },
    setRate: () => {},
    setVolume: value => { audio.volume = value; if (ready) applyAudio(); },
    setMuted: muted => { audio.muted = muted; if (ready) applyAudio(); },
    destroy() {
      destroyed = true;
      ready = false;
      yt?.destroy();
      wrapper.remove();
    }
  };
}

export function createPlayer(stage, mount) {
  let backend = null;
  let source = '';
  let aspect = { mode: 'fit', zoom: 1.25 };
  let audio = { volume: 1, muted: false };

  /** Menghitung ukuran gambar sesuai pilihan tampilan, lalu menaruhnya di tengah. */
  function layout() {
    if (!backend) return;
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    if (!W || !H) return;

    const natural = backend.ratio();
    const contain = ratio => (W / H > ratio ? [H * ratio, H] : [W, W / ratio]);
    let [width, height] = contain(natural);

    if (aspect.mode === 'stretch') [width, height] = [W, H];
    else if (aspect.mode === 'cover') {
      const scale = Math.max(W / width, H / height);
      [width, height] = [width * scale, height * scale];
    } else if (aspect.mode === 'zoom') [width, height] = [width * aspect.zoom, height * aspect.zoom];
    else if (aspect.mode.includes(':')) {
      const [a, b] = aspect.mode.split(':').map(Number);
      [width, height] = contain(a / b);
    }

    // Iframe YouTube tidak mendukung object-fit, jadi dirender 16:9 lalu diskalakan
    const isVideo = backend.element.tagName === 'VIDEO';
    const [baseW, baseH] = isVideo ? [width, height] : contain(natural);
    Object.assign(backend.element.style, {
      width: `${baseW}px`,
      height: `${baseH}px`,
      left: `${(W - baseW) / 2}px`,
      top: `${(H - baseH) / 2}px`,
      transform: isVideo ? '' : `scale(${width / baseW}, ${height / baseH})`
    });
  }

  new ResizeObserver(layout).observe(stage);

  const call = (name, fallback) => (...args) => (backend ? backend[name](...args) : fallback);

  return {
    /** `key` membedakan segmen (mis. dua intro dengan link sama); bila kosong dipakai URL-nya. */
    load(url, type, key = url) {
      if (key === source) return false;
      backend?.destroy();
      source = key;
      const create = type === 'youtube' ? createYouTubeBackend : createFileBackend;
      backend = create(url, mount, layout);
      backend.setVolume(audio.volume);
      backend.setMuted(audio.muted);
      layout();
      return true;
    },
    unload() {
      backend?.destroy();
      backend = null;
      source = '';
    },
    ready: call('ready', false),
    time: call('time', 0),
    duration: call('duration', 0),
    state: call('state', 'loading'),
    play: call('play'),
    pause: call('pause'),
    seek: call('seek'),
    setRate: call('setRate'),
    setVolume(value) { audio.volume = value; backend?.setVolume(value); },
    setMuted(muted) { audio.muted = muted; backend?.setMuted(muted); },
    isMuted: () => audio.muted,
    setAspect(mode, zoom) { aspect = { mode, zoom }; layout(); }
  };
}