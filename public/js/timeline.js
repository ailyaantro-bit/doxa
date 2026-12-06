// Perhitungan waktu: semua klien mengacu pada jam server yang sama.

let offset = 0;
let samples = [];

/**
 * t0/t1 = waktu klien saat kirim/terima, rx/tx = waktu server saat terima/balas.
 * Dipakai sampel dengan jeda jaringan terkecil karena paling akurat.
 */
export function addClockSample(t0, rx, tx, t1) {
  if (!rx || !tx) return;
  samples.push({ delay: (t1 - t0) - (tx - rx), offset: ((rx - t0) + (tx - t1)) / 2 });
  samples = samples.slice(-12);
  offset = samples.reduce((best, s) => (s.delay < best.delay ? s : best)).offset;
}

export function resetClock() {
  offset = 0;
  samples = [];
}

export const serverNow = () => Date.now() + offset;

/** Posisi film yang "seharusnya" menurut state room. */
export function roomPosition(studio, duration = 0) {
  const elapsed = studio.is_playing ? Math.max(0, (serverNow() - studio.updated_at) / 1000) : 0;
  const position = studio.position + elapsed;
  return duration > 0 ? Math.min(position, duration) : position;
}

export const countdownLeft = studio =>
  studio.is_playing ? Math.max(0, (studio.updated_at - serverNow()) / 1000) : 0;

/** Perkiraan posisi penonton lain saat ini berdasarkan heartbeat terakhirnya. */
export function memberPosition(playback, duration = 0) {
  const elapsed = playback.state === 'playing' ? Math.max(0, (serverNow() - playback.at) / 1000) : 0;
  const position = playback.pos + elapsed;
  return duration > 0 ? Math.min(position, duration) : position;
}
