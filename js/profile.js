(function () {
  'use strict';

  const A = window.AtlasAuth;
  const $ = id => document.getElementById(id);
  const ROLE_LABELS = { USER: 'مستخدم', MODERATOR: 'مشرف', ADMIN: 'مدير' };

  if (!A.isLoggedIn()) {
    location.href = 'index.html';
    return;
  }

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }

  function showErr(id, msg) {
    const el = $(id);
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function paintUser(u) {
    if (!u) return;
    $('pUsernameHeading').textContent = u.username;
    $('pRole').textContent = ROLE_LABELS[u.role] || u.role;
    $('pEmailDisplay').textContent = u.email;
    $('pPoints').textContent = u.points ?? 0;
    $('newUsername').value = u.username;
  }

  function saveAuthResponse(data) {
    if (data.token && data.user) {
      localStorage.setItem('atlas-token', data.token);
      localStorage.setItem('atlas-user', JSON.stringify(data.user));
      location.reload();
    }
  }

  // Initial load
  paintUser(A.getUser());
  A.refreshMe().then(u => {
    if (!u) { location.href = 'index.html'; return; }
    paintUser(u);
  });

  $('profLogoutBtn').addEventListener('click', () => {
    A.logout();
    location.href = 'index.html';
  });

  // 1. Update username
  $('usernameForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    showErr('usernameErr', '');
    const username = $('newUsername').value.trim();
    if (username.length < 3) return showErr('usernameErr', 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل.');

    const res = await A.authFetch('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ username })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showErr('usernameErr', data.error || 'تعذّر تحديث اسم المستخدم.');

    toast('تم تحديث اسم المستخدم');
    setTimeout(() => saveAuthResponse(data), 500);
  });

  // 2. Email change
  $('emailRequestForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    showErr('emailErr', '');
    const newEmail = $('newEmail').value.trim();
    if (!newEmail.includes('@')) return showErr('emailErr', 'يرجى إدخال بريد إلكتروني صحيح.');

    const res = await A.authFetch('/auth/email/request-change', {
      method: 'POST',
      body: JSON.stringify({ newEmail })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showErr('emailErr', data.error || 'تعذّر إرسال رمز التحقق.');

    $('emailPendingHint').textContent = `أرسلنا رمز التحقق إلى: ${data.pendingEmail}`;
    $('emailConfirmForm').hidden = false;
    $('emailCode').focus();
    toast('أُرسل رمز التحقق إلى البريد الجديد');
  });

  $('emailConfirmForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    showErr('emailErr', '');
    const code = $('emailCode').value.trim();
    const res = await A.authFetch('/auth/email/confirm', {
      method: 'POST',
      body: JSON.stringify({ code })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showErr('emailErr', data.error || 'رمز التحقق غير صحيح أو منتهي الصلاحية.');

    toast('تم تغيير البريد الإلكتروني بنجاح');
    setTimeout(() => saveAuthResponse(data), 600);
  });

  // 3. Password change
  $('pwdRequestForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    showErr('pwdErr', '');
    const currentPassword = $('currentPassword').value;
    if (!currentPassword) return showErr('pwdErr', 'يرجى إدخال كلمة المرور الحالية.');

    const res = await A.authFetch('/auth/password/request-code', {
      method: 'POST',
      body: JSON.stringify({ currentPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showErr('pwdErr', data.error || 'تعذّر إرسال رمز التحقق.');

    $('pwdConfirmForm').hidden = false;
    $('pwdCode').focus();
    toast('أُرسل رمز التحقق إلى بريدك الإلكتروني');
  });

  $('pwdConfirmForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    showErr('pwdErr', '');
    const code = $('pwdCode').value.trim();
    const newPassword = $('newPassword').value;
    if (newPassword.length < 6) return showErr('pwdErr', 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.');

    const res = await A.authFetch('/auth/password/confirm', {
      method: 'POST',
      body: JSON.stringify({ code, newPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showErr('pwdErr', data.error || 'رمز التحقق غير صحيح أو منتهي الصلاحية.');

    $('pwdRequestForm').reset();
    $('pwdConfirmForm').reset();
    $('pwdConfirmForm').hidden = true;
    toast('تم تغيير كلمة المرور بنجاح');
  });
})();