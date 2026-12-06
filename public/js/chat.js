// Live chat, stiker gambar, reaksi melayang, dan permintaan penonton.
import { api } from './api.js';
import { $, el, toast } from './utils.js';

const REACTIONS = ['🍿', '😂', '😱', '😭', '❤️', '🔥', '👏'];
const REQUESTS = {
  pause: 'minta dijeda sebentar ✋',
  rewind: 'minta diulang sedikit ↩',
  volume: 'bilang suara filmnya bermasalah 🔈',
  ready: 'sudah siap menonton ✅'
};

let stickers = [];
let context = null; // { code, hostId, userId, isHost, onSent }
let lastTimestamp = 0;
let unread = 0;
let firstBatch = true;

/** Spreadsheet hanya menyimpan ID stiker; gambarnya diambil dari assets/stickers/. */
export function stickerSource(sticker) {
  return /^https:\/\//i.test(sticker.file)
    ? sticker.file
    : `assets/stickers/${encodeURIComponent(sticker.file)}`;
}

export const chatCursor = () => lastTimestamp;

export function initChat() {
  $('reactionBar').append(...REACTIONS.map(emoji =>
    el('button', { class: 'btn btn-sm react-btn', type: 'button', text: emoji, onclick: () => send('reaction', emoji) })));

  document.querySelectorAll('[data-request]').forEach(button => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      if (await send('request', button.dataset.request)) toast('Terkirim ke room.');
      setTimeout(() => { button.disabled = false; }, 5000);
    });
  });

  $('chatForm').addEventListener('submit', async event => {
    event.preventDefault();
    const input = $('chatInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    if (!await send('chat', text) && !input.value) input.value = text;
  });

  $('btnStickers').addEventListener('click', () => toggleTray($('stickerTray').hidden));

  document.querySelectorAll('[data-side-tab]').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.sideTab));
  });
}

function switchTab(name) {
  document.querySelectorAll('[data-side-tab]').forEach(t => t.classList.toggle('active', t.dataset.sideTab === name));
  $('paneChat').hidden = name !== 'chat';
  $('paneTimeline').hidden = name !== 'timeline';
  if (name === 'chat') {
    setUnread(0);
    $('chatMessages').scrollTop = $('chatMessages').scrollHeight;
  }
}

function setUnread(count) {
  unread = count;
  $('chatUnread').hidden = !count;
  $('chatUnread').textContent = String(count);
}

function toggleTray(open) {
  $('stickerTray').hidden = !open;
  $('btnStickers').setAttribute('aria-expanded', String(open));
}

export async function startChat(roomContext) {
  context = roomContext;
  lastTimestamp = 0;
  firstBatch = true;
  $('chatMessages').replaceChildren();
  $('fxLayer').replaceChildren();
  toggleTray(false);
  switchTab('chat');
  try {
    ({ stickers } = await api('stickers'));
  } catch {
    stickers = [];
  }
  $('stickerTray').replaceChildren(...(stickers.length
    ? stickers.map(s => el('button', {
        type: 'button', title: s.name, 'aria-label': `Kirim stiker ${s.name}`,
        onclick: () => { toggleTray(false); send('sticker', s.id); }
      }, el('img', { src: stickerSource(s), alt: s.name, loading: 'lazy' })))
    : [el('p', { text: 'Belum ada stiker aktif.' })]));
}

export function stopChat() {
  context = null;
  $('fxLayer').replaceChildren();
}

async function send(type, message) {
  if (!context) return false;
  try {
    await api('send_chat', { room_code: context.code, type, message });
    // Efek milik sendiri langsung tampil tanpa menunggu polling
    if (type === 'reaction') floatEmoji(message);
    context?.onSent();
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  }
}

function floatEmoji(emoji) {
  const node = el('div', { class: 'fx-emoji', text: emoji, style: `left:${10 + Math.random() * 80}%` });
  $('fxLayer').append(node);
  setTimeout(() => node.remove(), 2600);
}

function popSticker(sticker, sender) {
  if ($('fxLayer').querySelectorAll('.fx-sticker').length >= 4) return;
  const node = el('div', { class: 'fx-sticker', style: `left:${5 + Math.random() * 65}%` },
    el('img', { src: stickerSource(sticker), alt: '' }),
    el('span', { text: sender }));
  $('fxLayer').append(node);
  setTimeout(() => node.remove(), 3400);
}

export function receiveChats(chats) {
  if (!context) return;
  const list = $('chatMessages');
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  let added = 0;

  for (const chat of chats) {
    if (chat.timestamp <= lastTimestamp) continue;
    lastTimestamp = chat.timestamp;
    const own = chat.user_id === context.userId;

    if (chat.type === 'reaction') {
      if (!own && !firstBatch) floatEmoji(chat.message);
      continue;
    }

    if (chat.type === 'request') {
      const text = `${chat.sender} ${REQUESTS[chat.message] || ''}`;
      list.append(el('div', { class: 'chat-system', text }));
      if (context.isHost && !own && !firstBatch) toast(text);
      added++;
      continue;
    }

    let body;
    if (chat.type === 'sticker') {
      const sticker = stickers.find(s => s.id === chat.message);
      body = sticker
        ? el('img', { class: 'chat-sticker', src: stickerSource(sticker), alt: sticker.name })
        : el('em', { text: '(stiker tidak tersedia)' });
      if (sticker && !firstBatch) popSticker(sticker, chat.sender);
    } else {
      body = el('div', { text: chat.message });
    }

    list.append(el('div', { class: 'chat-msg' },
      el('div', { class: 'chat-head' },
        el('span', {}, `${chat.avatar} `, el('strong', { text: chat.sender }),
          chat.user_id === context.hostId && el('span', { class: 'host-tag', text: 'HOST' })),
        el('time', { text: new Date(chat.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) })),
      body));
    added++;
  }

  while (list.children.length > 150) list.firstChild.remove();
  if (added) {
    if (nearBottom || firstBatch) list.scrollTop = list.scrollHeight;
    if ($('paneChat').hidden && !firstBatch) setUnread(unread + added);
  }
  firstBatch = false;
}
