// Panel "Timeline": posisi tiap penonton dibandingkan timeline room.
import { memberPosition } from './timeline.js';
import { $, el, formatTime } from './utils.js';

const TOLERANCE = 2; // detik
const rows = new Map(); // user_id -> { card, marker, status, time, bar }

export function resetMembers() {
  rows.clear();
  $('memberList').replaceChildren();
  $('timelineMarkers').replaceChildren();
  $('viewerCount').textContent = '0';
  $('syncSummary').textContent = '';
}

function createRow(member, context) {
  const status = el('small', {});
  const time = el('span', { class: 'member-time' });
  const bar = el('i', {});
  const kick = context.isHost && member.user_id !== context.userId
    && el('button', { class: 'kick-btn', type: 'button', text: 'Keluarkan', onclick: () => context.onKick(member) });
  const card = el('div', { class: 'member' },
    el('div', { class: 'member-top' },
      el('span', { class: 'member-avatar', text: member.avatar }),
      el('div', { class: 'member-name' },
        el('span', { text: member.user_id === context.userId ? `${member.name} (Anda)` : member.name }),
        member.is_host && el('span', { class: 'host-tag', text: 'HOST' }),
        status),
      time, kick),
    el('div', { class: 'member-bar' }, bar));
  const marker = el('div', { class: 'marker', text: member.avatar, title: member.name });
  $('memberList').append(card);
  $('timelineMarkers').append(marker);
  return { card, marker, status, time, bar };
}

function describe(state, drift) {
  if (state === 'error') return ['⚠ Video gagal dimuat', false];
  if (state === 'blocked') return ['⚠ Belum menekan tombol putar', false];
  if (state === 'loading') return ['… Memuat video', false];
  if (state === 'buffering') return ['⏳ Buffering', false];
  if (Math.abs(drift) <= TOLERANCE) return ['✓ Sinkron', true];
  const seconds = Math.round(Math.abs(drift));
  return [drift < 0 ? `▼ Tertinggal ${seconds} dtk` : `▲ Lebih cepat ${seconds} dtk`, false];
}

export function renderMembers(members, target, duration, context) {
  const online = new Set(members.map(m => m.user_id));
  for (const [id, row] of rows) {
    if (!online.has(id)) {
      row.card.remove();
      row.marker.remove();
      rows.delete(id);
    }
  }

  let synced = 0;
  for (const member of members) {
    if (!rows.has(member.user_id)) rows.set(member.user_id, createRow(member, context));
    const row = rows.get(member.user_id);
    // Data diri sendiri diambil langsung dari pemutar, bukan dari server
    const isSelf = member.user_id === context.userId;
    const position = isSelf ? context.selfPosition : memberPosition(member.playback, duration);
    const state = isSelf ? context.selfState : member.playback.state;
    const [label, ok] = describe(state, position - target);
    if (ok) synced++;

    // Bilah dan penanda menunjukkan posisi di dalam film; intro dihitung 0%
    const movie = context.movieDuration || 0;
    const percent = movie > 0 ? Math.max(0, Math.min(100, ((position - (context.offset || 0)) / movie) * 100)) : 0;
    row.status.textContent = label;
    row.time.textContent = formatTime(position);
    row.bar.style.width = `${percent}%`;
    row.marker.style.left = `${percent}%`;
    row.marker.hidden = !movie;
    row.card.classList.toggle('off', !ok);
    row.marker.classList.toggle('off', !ok);
  }

  $('viewerCount').textContent = String(members.length);
  $('syncSummary').textContent = members.length ? `${synced} dari ${members.length} penonton sinkron` : '';
}
