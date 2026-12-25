/* ============ js/auth.js ============
 * Manages JWT token, user profile, auth API calls, and system-aware theme sync.
 */
window.AtlasAuth = (function () {
  'use strict';

  const D = window.AtlasData;
  const TOKEN_KEY = 'atlas-token';
  const USER_KEY = 'atlas-user';
  const THEME_KEY = 'atlas-theme-pref'; // 'system' | 'light' | 'dark'

  let token = null;
  let user = null;
  let themePref = 'system';

  try {
    token = localStorage.getItem(TOKEN_KEY) || null;
    const rawUser = localStorage.getItem(USER_KEY);
    user = rawUser ? JSON.parse(rawUser) : null;
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === 'system' || savedTheme === 'light' || savedTheme === 'dark') {
      themePref = savedTheme;
    }
  } catch (e) {}

  function saveSession(newToken, newUser) {
    token = newToken;
    user = newUser;
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);

      if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
      else localStorage.removeItem(USER_KEY);
    } catch (e) {}
  }

  function resolveTheme(pref) {
    if (pref === 'dark') return 'dark';
    if (pref === 'system') {
      try {
        if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
          return 'dark';
        }
      } catch (e) {}
    }
    return 'light'; // Safe default if unset or if reading preference fails
  }

  function applyTheme(pref) {
    themePref = (pref === 'system' || pref === 'light' || pref === 'dark') ? pref : 'system';
    try { localStorage.setItem(THEME_KEY, themePref); } catch (e) {}
    document.documentElement.dataset.theme = resolveTheme(themePref);
  }

  function getToken() { return token; }
  function getUser() { return user; }
  function getThemePref() { return themePref; }
  function isLoggedIn() { return !!(token && user); }

  async function authFetch(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    return fetch(`${D.API_BASE_URL}${path}`, Object.assign({}, options, { headers }));
  }

  async function parseError(res, fallback) {
    try {
      const data = await res.json();
      return data.error || fallback;
    } catch (e) {
      return fallback;
    }
  }

  async function register(username, email, password) {
    const res = await fetch(`${D.API_BASE_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password })
    });
    if (!res.ok) throw new Error(await parseError(res, 'تعذّر إنشاء الحساب.'));
    return res.json();
  }

  async function verifyEmail(email, code) {
    const res = await fetch(`${D.API_BASE_URL}/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code })
    });
    if (!res.ok) throw new Error(await parseError(res, 'رمز التحقق غير صحيح أو منتهي الصلاحية.'));
    const data = await res.json();
    saveSession(data.token, data.user);
    if (data.user.themePref) applyTheme(data.user.themePref);
    return data.user;
  }

  async function resendCode(email) {
    const res = await fetch(`${D.API_BASE_URL}/auth/resend-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    if (!res.ok) throw new Error(await parseError(res, 'تعذّر إعادة إرسال الرمز.'));
    return res.json();
  }

  async function login(email, password) {
    const res = await fetch(`${D.API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    if (!res.ok) {
      const msg = res.status === 401
        ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
        : await parseError(res, 'تعذّر تسجيل الدخول.');
      throw new Error(msg);
    }
    const data = await res.json();
    saveSession(data.token, data.user);
    if (data.user.themePref) applyTheme(data.user.themePref);
    return data.user;
  }

  function logout() {
    saveSession(null, null);
  }

  async function refreshMe() {
    if (!token) return null;
    try {
      const res = await authFetch('/auth/me');
      if (res.status === 401) {
        logout();
        return null;
      }
      if (!res.ok) return user;
      const fresh = await res.json();
      saveSession(token, fresh);
      if (fresh.themePref) applyTheme(fresh.themePref);
      return fresh;
    } catch (e) {
      return user;
    }
  }

  async function setThemePref(pref) {
    if (pref !== 'system' && pref !== 'light' && pref !== 'dark') return;
    applyTheme(pref);
    if (user) {
      user = Object.assign({}, user, { themePref: pref });
      try { localStorage.setItem(USER_KEY, JSON.stringify(user)); } catch (e) {}
    }
    if (token) {
      try {
        await authFetch('/auth/theme', {
          method: 'PUT',
          body: JSON.stringify({ themePref: pref })
        });
      } catch (e) {
        console.warn('Could not sync theme preference to server.', e);
      }
    }
  }

  // Keep theme in sync with OS changes when set to 'system'
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if (themePref === 'system') applyTheme('system'); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  applyTheme(themePref);

  return {
    getToken,
    getUser,
    getThemePref,
    isLoggedIn,
    authFetch,
    register,
    verifyEmail,
    resendCode,
    login,
    logout,
    refreshMe,
    setThemePref,
    applyTheme
  };
})();