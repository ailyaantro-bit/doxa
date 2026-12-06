// Halaman profil: semua user (penonton dan host) bisa mengganti nama, emoticon, dan password.
import { api } from './api.js';
import { $, el, showError, toast, withBusy } from './utils.js';

// Harus sama persis dengan daftar AVATARS di gas/kode.gs (server menolak yang lain)
export const AVATARS = ['🍿', '🎬', '🦊', '🐼', '🚀', '🎧', '😎', '🤩', '😂', '🥳', '😴', '🤓', '🧐', '😈', '👻', '🤖', '👽', '🦄', '🐱', '🐶', '🐰', '🐻', '🐨', '🐯', '🦁', '🐸', '🐵', '🐧', '🦉', '🐙', '🦖', '🐢', '🌟', '🔥', '💎', '🎮', '🎸', '🍕', '🍩', '⚡'];

let user = null;
let chosen = '';
let onUpdate = () => {};

export function initProfile(options) {
  onUpdate = options.onUpdate;
  $('avatarGrid').replaceChildren(...AVATARS.map(emoji => el('button', {
    class: 'avatar-btn', type: 'button', role: 'radio', 'aria-checked': 'false',
    'aria-label': `Pilih emoticon ${emoji}`, 'data-emoji': emoji, text: emoji,
    onclick: () => choose(emoji)
  })));
  $('profileForm').addEventListener('submit', saveProfile);
  $('passwordForm').addEventListener('submit', savePassword);
}

export function showProfile(currentUser) {
  user = currentUser;
  $('profileView').hidden = false;
  $('profileUsername').value = user.username;
  $('profileDisplay').value = user.name;
  $('profileRole').textContent = user.role === 'host' ? 'Host' : 'Penonton';
  $('profileRole').classList.toggle('host', user.role === 'host');
  showError($('profileError'));
  showError($('passwordError'));
  choose(user.avatar);
}

export function hideProfile() {
  $('profileView').hidden = true;
  $('passwordForm').reset();
}

function choose(emoji) {
  chosen = emoji;
  $('profileAvatar').textContent = emoji;
  document.querySelectorAll('.avatar-btn').forEach(button => {
    const selected = button.dataset.emoji === emoji;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-checked', String(selected));
  });
}

async function saveProfile(event) {
  event.preventDefault();
  showError($('profileError'));
  await withBusy(event.submitter, 'Menyimpan…', async () => {
    try {
      const data = await api('update_profile', {
        display_name: $('profileDisplay').value.trim(),
        avatar: chosen
      });
      user = data.user;
      onUpdate(user);
      toast('Profil disimpan.');
    } catch (err) {
      showError($('profileError'), err.message);
    }
  });
}

async function savePassword(event) {
  event.preventDefault();
  showError($('passwordError'));
  const next = $('pwNew').value;
  if (next !== $('pwConfirm').value) return showError($('passwordError'), 'Konfirmasi password tidak sama.');
  await withBusy(event.submitter, 'Menyimpan…', async () => {
    try {
      await api('change_password', { old_password: $('pwOld').value, new_password: next });
      $('passwordForm').reset();
      toast('Password diganti.');
    } catch (err) {
      showError($('passwordError'), err.message);
    }
  });
}
