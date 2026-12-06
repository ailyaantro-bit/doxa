import { api, setToken } from './api.js';
import { $, showError, withBusy } from './utils.js';

export function showAuth(message = '') {
  $('authView').hidden = false;
  showError($('authError'), message);
}

export function initAuth(onSuccess) {
  const forms = { login: $('loginForm'), register: $('registerForm') };

  document.querySelectorAll('[data-auth-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('[data-auth-tab]').forEach(t => t.classList.toggle('active', t === tab));
      for (const [name, form] of Object.entries(forms)) form.hidden = name !== tab.dataset.authTab;
      showError($('authError'));
    });
  });

  for (const [action, form] of Object.entries(forms)) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      showError($('authError'));
      const data = Object.fromEntries(new FormData(form));
      await withBusy(form.querySelector('button'), 'Memproses…', async () => {
        try {
          const result = await api(action, data);
          setToken(result.token);
          form.reset();
          $('authView').hidden = true;
          onSuccess(result.user);
        } catch (err) {
          showError($('authError'), err.message);
        }
      });
    });
  }
}
